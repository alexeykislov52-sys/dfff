'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('uc',{
 dashboard:()=>ipcRenderer.invoke('dashboard'),listSuppliers:()=>ipcRenderer.invoke('suppliers:list'),saveSupplier:v=>ipcRenderer.invoke('suppliers:save',v),
 listConsumers:q=>ipcRenderer.invoke('consumers:list',q||''),saveConsumer:v=>ipcRenderer.invoke('consumers:save',v),listContracts:id=>ipcRenderer.invoke('contracts:list',id),addContract:v=>ipcRenderer.invoke('contracts:add',v),
 importExcel:()=>ipcRenderer.invoke('import:excel'),openDataFolder:()=>ipcRenderer.invoke('data:folder'),
 listAllContracts:()=>ipcRenderer.invoke('contracts:all'),listClaims:()=>ipcRenderer.invoke('claims:list'),createClaim:v=>ipcRenderer.invoke('claims:create',v),
 listSignatories:id=>ipcRenderer.invoke('claims:signatories',id),saveSignatory:v=>ipcRenderer.invoke('claims:signatory-save',v),setClaimSignatory:v=>ipcRenderer.invoke('claims:set-signatory',v),
 generateClaim:id=>ipcRenderer.invoke('claims:generate',id),previewClaim:id=>ipcRenderer.invoke('claims:preview',id),approveClaim:id=>ipcRenderer.invoke('claims:approve',id),
 openFile:f=>ipcRenderer.invoke('claims:open-file',f),sendClaim:id=>ipcRenderer.invoke('claims:send',id),listSends:()=>ipcRenderer.invoke('mail:sends'),checkMail:()=>ipcRenderer.invoke('mail:check'),
 auditList:()=>ipcRenderer.invoke('audit:list'),openTemplates:()=>ipcRenderer.invoke('templates:folder'),restoreBackup:()=>ipcRenderer.invoke('data:restore')
});
