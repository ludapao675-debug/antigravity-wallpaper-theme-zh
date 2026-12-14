'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {safeRelative} = require('./media');
const {imageFormats} = require('./imports');

const FOLDER_IMAGE_ID = /^folder-[a-f0-9]{32}$/;
const GUI_TIMEOUT = 180000;
const MAX_IMAGES = 2000;
const run = promisify(execFile);

async function pickWindowsFolder(signal) {
    if(process.platform!=='win32') throw Error('Folder selection requires Windows');
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const script = `
        $ErrorActionPreference = 'Stop'
        Add-Type -AssemblyName System.Windows.Forms
        [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
        $owner = [System.Windows.Forms.Form]::new()
        $owner.ShowInTaskbar = $false
        $owner.TopMost = $true
        $owner.Opacity = 0
        $chooser = [System.Windows.Forms.FolderBrowserDialog]::new()
        $chooser.Description = '选择静态壁纸文件夹'
        $chooser.ShowNewFolderButton = $false
        try {
          $owner.Show()
          $owner.Activate()
          if ($chooser.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
            [Console]::Write($chooser.SelectedPath)
          }
        } finally { $chooser.Dispose(); $owner.Dispose() }
    `;
    const {stdout}=await run(powershell,['-NoProfile','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
        encoding:'utf8',windowsHide:true,timeout:GUI_TIMEOUT,maxBuffer:16384,signal
    });
    return stdout.trim();
}

class StaticFolder {
    constructor(file,picker=pickWindowsFolder) {
        this.file=file;
        this.picker=picker;
        this.stop=new AbortController();
        this.root='';
    }
    init() {
        if(!this.ready)this.ready=(async()=>{
            try {
                if((await fs.stat(this.file)).size>16384)return;
                const record=JSON.parse(await fs.readFile(this.file,'utf8'));
                if(typeof record.root==='string'&&path.isAbsolute(record.root))this.root=record.root;
            } catch {}
        })();
        return this.ready;
    }
    async pick() {
        if(this.choosing)return this.choosing;
        this.choosing=(async()=>{
            await this.init();
            const selected=await this.picker(this.stop.signal);
            if(!selected)return {ok:true,canceled:true};
            const root=await fs.realpath(selected);
            if(!(await fs.stat(root)).isDirectory())throw Error('Select a folder');
            const result=await this.scan(root);
            if(result.unavailable||!result.items.length)return {ok:true,empty:true};
            await fs.mkdir(path.dirname(this.file),{recursive:true});
            const temp=this.file+'.tmp-'+randomUUID();
            try{
                await fs.writeFile(temp,JSON.stringify({root}),{flag:'wx',mode:0o600});
                await fs.rename(temp,this.file);
            }finally{await fs.unlink(temp).catch(()=>{});}
            this.root=root;
            this.cache={root,result,updated:Date.now(),byId:new Map(result.items.map(item=>[item.id,item]))};
            return result;
        })().finally(()=>{this.choosing=null;});
        return this.choosing;
    }
    async scan(root) {
        const name=path.basename(root)||root;
        const items=[];
        let limited=false;
        try{
            if(path.relative(root,await fs.realpath(root)))throw Error('Wallpaper folder moved');
            const directory=await fs.opendir(root);
            for await(const entry of directory){
                if(!entry.isFile()||!safeRelative(entry.name)||!imageFormats[path.extname(entry.name).toLowerCase()])continue;
                if(items.length===MAX_IMAGES){limited=true;break;}
                const id='folder-'+createHash('sha256').update(root+'\0'+entry.name).digest('hex').slice(0,32);
                items.push({id,title:entry.name,relFile:'image'});
            }
        }catch{return {ok:true,name,items:[],unavailable:true};}
        items.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN',{numeric:true}));
        return {ok:true,name,items,limited};
    }
    async list(force=false) {
        await this.init();
        const root=this.root;
        if(!root)return {ok:true,name:'',items:[]};
        if(this.loading?.root===root)return this.loading.pending;
        if(!force&&this.cache?.root===root&&Date.now()-this.cache.updated<5000)return this.cache.result;
        const scan={root};
        this.loading=scan;
        scan.pending=this.scan(root).then(result=>{
            if(this.root===root)this.cache={root,result,updated:Date.now(),byId:new Map(result.items.map(item=>[item.id,item]))};
            return result;
        }).finally(()=>{if(this.loading===scan)this.loading=null;});
        return scan.pending;
    }
    async media(id,rel) {
        if(!FOLDER_IMAGE_ID.test(id)||rel!=='image')throw Error('Unknown static image');
        await this.list();
        const root=this.root;
        const item=this.cache?.root===root&&this.cache.byId.get(id);
        if(!item||path.relative(root,await fs.realpath(root)))throw Error('Static image unavailable');
        const expected=path.join(root,item.title);
        const actual=await fs.realpath(expected);
        if(path.relative(expected,actual))throw Error('Linked static image');
        const stat=await fs.stat(actual);
        if(!stat.isFile())throw Error('Static image unavailable');
        return {path:actual,length:stat.size,offset:0,mime:imageFormats[path.extname(actual).toLowerCase()]};
    }
    close() {this.stop.abort();}
}

module.exports={StaticFolder,FOLDER_IMAGE_ID};
