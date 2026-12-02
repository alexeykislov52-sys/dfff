'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const SCHEMA = `
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS suppliers(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, inn TEXT DEFAULT '', kpp TEXT DEFAULT '', ogrn TEXT DEFAULT '', legal_address TEXT DEFAULT '', bank_name TEXT DEFAULT '', bik TEXT DEFAULT '', corr_account TEXT DEFAULT '', payment_account TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '', custom_fields TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS signatories(
 id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE, full_name TEXT NOT NULL, position TEXT DEFAULT '', authority TEXT DEFAULT '', signature_text TEXT DEFAULT '', is_default INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS consumers(
 id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, email TEXT DEFAULT '', phone TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS contracts(
 id INTEGER PRIMARY KEY, consumer_id INTEGER NOT NULL REFERENCES consumers(id) ON DELETE CASCADE, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), contract_number TEXT NOT NULL DEFAULT '', kp_number TEXT NOT NULL DEFAULT '', premises_address TEXT DEFAULT '', external_id TEXT DEFAULT '', UNIQUE(consumer_id,supplier_id,contract_number,kp_number,external_id)
);
CREATE TABLE IF NOT EXISTS import_batches(
 id INTEGER PRIMARY KEY, file_name TEXT NOT NULL, imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, rows_total INTEGER DEFAULT 0, consumers_new INTEGER DEFAULT 0, suppliers_new INTEGER DEFAULT 0, contracts_new INTEGER DEFAULT 0, warnings TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS import_rows(
 id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE, row_number INTEGER NOT NULL, status TEXT NOT NULL, detail TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS claims(
 id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES contracts(id), batch_id INTEGER REFERENCES import_batches(id), debt REAL NOT NULL DEFAULT 0, penalty REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0, period TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', document_docx TEXT DEFAULT '', document_pdf TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sends(
 id INTEGER PRIMARY KEY, claim_id INTEGER NOT NULL REFERENCES claims(id), recipient TEXT NOT NULL, outlook_entry_id TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'queued', error TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_consumers_email ON consumers(email);

CREATE INDEX IF NOT EXISTS idx_contracts_supplier ON contracts(supplier_id);
CREATE TABLE IF NOT EXISTS claim_signatories(
 id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
 full_name TEXT NOT NULL, position TEXT DEFAULT '', authority TEXT DEFAULT '', signature_text TEXT DEFAULT '', is_default INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS claim_events(
 id INTEGER PRIMARY KEY, claim_id INTEGER REFERENCES claims(id), event_type TEXT NOT NULL,
 details TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS templates(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, file_path TEXT NOT NULL, is_default INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS audit_log(
 id INTEGER PRIMARY KEY, entity_type TEXT NOT NULL, entity_id INTEGER, action TEXT NOT NULL,
 details TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS delivery_events(
 id INTEGER PRIMARY KEY, send_id INTEGER NOT NULL REFERENCES sends(id) ON DELETE CASCADE,
 event_type TEXT NOT NULL, subject TEXT DEFAULT '', received_at TEXT DEFAULT CURRENT_TIMESTAMP, details TEXT DEFAULT ''
);

`;

class AppDatabase {
 constructor(file) { fs.mkdirSync(path.dirname(file), {recursive:true}); this.db=new Database(file); this.db.pragma('journal_mode = WAL'); this.db.exec(SCHEMA);
   const cols=this.db.prepare("PRAGMA table_info(claims)").all().map(x=>x.name);
   for(const [name,ddl] of Object.entries({signatory_id:"INTEGER",previewed_at:"TEXT",approved_at:"TEXT",recipient_email:"TEXT DEFAULT ''",claim_ref:"TEXT DEFAULT ''",period_start:"TEXT DEFAULT ''",period_end:"TEXT DEFAULT ''",created_by:"TEXT DEFAULT ''"})){
     if(!cols.includes(name)) this.db.exec(`ALTER TABLE claims ADD COLUMN ${name} ${ddl}`);
   }
 }
 dashboard(){return {suppliers:this.db.prepare('SELECT count(*) n FROM suppliers').get().n, consumers:this.db.prepare('SELECT count(*) n FROM consumers').get().n, contracts:this.db.prepare('SELECT count(*) n FROM contracts').get().n, missingEmail:this.db.prepare("SELECT count(*) n FROM consumers WHERE trim(coalesce(email,''))=''").get().n, claims:this.db.prepare('SELECT count(*) n FROM claims').get().n};}
 listSuppliers(){return this.db.prepare('SELECT * FROM suppliers ORDER BY name').all().map(x=>({...x,custom_fields:JSON.parse(x.custom_fields||'{}')}));}
 saveSupplier(s){const fields=JSON.stringify(s.custom_fields||{}); if(s.id){this.db.prepare(`UPDATE suppliers SET name=?,inn=?,kpp=?,ogrn=?,legal_address=?,bank_name=?,bik=?,corr_account=?,payment_account=?,phone=?,email=?,custom_fields=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(s.name,s.inn||'',s.kpp||'',s.ogrn||'',s.legal_address||'',s.bank_name||'',s.bik||'',s.corr_account||'',s.payment_account||'',s.phone||'',s.email||'',fields,s.id);return s.id;} return this.db.prepare(`INSERT INTO suppliers(name,inn,kpp,ogrn,legal_address,bank_name,bik,corr_account,payment_account,phone,email,custom_fields) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(s.name,s.inn||'',s.kpp||'',s.ogrn||'',s.legal_address||'',s.bank_name||'',s.bik||'',s.corr_account||'',s.payment_account||'',s.phone||'',s.email||'',fields).lastInsertRowid;}
 listConsumers(filter=''){const q='%'+filter+'%';return this.db.prepare(`SELECT c.*, count(ct.id) contracts_count, group_concat(DISTINCT s.name) suppliers FROM consumers c LEFT JOIN contracts ct ON ct.consumer_id=c.id LEFT JOIN suppliers s ON s.id=ct.supplier_id WHERE c.full_name LIKE ? OR c.email LIKE ? OR ct.kp_number LIKE ? OR ct.contract_number LIKE ? GROUP BY c.id ORDER BY c.full_name`).all(q,q,q,q);}
 saveConsumer(c){if(c.id){this.db.prepare('UPDATE consumers SET full_name=?,email=?,phone=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(c.full_name,c.email||'',c.phone||'',c.notes||'',c.id);return c.id;}return this.db.prepare('INSERT INTO consumers(full_name,email,phone,notes) VALUES(?,?,?,?)').run(c.full_name,c.email||'',c.phone||'',c.notes||'').lastInsertRowid;}
 listContracts(consumerId){return this.db.prepare(`SELECT ct.*,s.name supplier_name FROM contracts ct JOIN suppliers s ON s.id=ct.supplier_id WHERE ct.consumer_id=? ORDER BY s.name,ct.contract_number`).all(consumerId);}
 addContract(c){return this.db.prepare(`INSERT OR IGNORE INTO contracts(consumer_id,supplier_id,contract_number,kp_number,premises_address,external_id) VALUES(?,?,?,?,?,?)`).run(c.consumer_id,c.supplier_id,c.contract_number||'',c.kp_number||'',c.premises_address||'',c.external_id||'').changes;}
 importBatch(fileName, rows){const tx=this.db.transaction(()=>{const batch=this.db.prepare('INSERT INTO import_batches(file_name,rows_total) VALUES(?,?)').run(fileName,rows.length);let ns=0,nc=0,nk=0;const findS=this.db.prepare('SELECT id FROM suppliers WHERE name=?');const insS=this.db.prepare('INSERT INTO suppliers(name) VALUES(?)');const findC=this.db.prepare('SELECT id FROM consumers WHERE lower(full_name)=lower(?)');const insC=this.db.prepare('INSERT INTO consumers(full_name,email) VALUES(?,?)');const updC=this.db.prepare("UPDATE consumers SET email=CASE WHEN trim(coalesce(email,''))='' THEN ? ELSE email END,updated_at=CURRENT_TIMESTAMP WHERE id=?");const insK=this.db.prepare('INSERT OR IGNORE INTO contracts(consumer_id,supplier_id,contract_number,kp_number,premises_address,external_id) VALUES(?,?,?,?,?,?)');const log=this.db.prepare('INSERT INTO import_rows(batch_id,row_number,status,detail) VALUES(?,?,?,?)');
 rows.forEach((r,i)=>{try{const supplier=(r.supplier||'').trim();const name=(r.full_name||'').trim();if(!supplier||!name){log.run(batch.lastInsertRowid,i+2,'warning','Не заполнено имя потребителя или поставщика');return;}let s=findS.get(supplier);if(!s){const id=insS.run(supplier).lastInsertRowid;s={id};ns++;}let c=findC.get(name);if(!c){const id=insC.run(name,(r.email||'').trim()).lastInsertRowid;c={id};nc++;}else if(r.email)updC.run(r.email.trim(),c.id);const change=insK.run(c.id,s.id,String(r.contract_number||''),String(r.kp_number||''),String(r.premises_address||''),String(r.external_id||''));if(change.changes)nk++;log.run(batch.lastInsertRowid,i+2,'ok','Импортировано');}catch(e){log.run(batch.lastInsertRowid,i+2,'error',e.message);}});
 this.db.prepare('UPDATE import_batches SET consumers_new=?,suppliers_new=?,contracts_new=? WHERE id=?').run(nc,ns,nk,batch.lastInsertRowid);return {id:Number(batch.lastInsertRowid),consumersNew:nc,suppliersNew:ns,contractsNew:nk,rows:rows.length};});return tx();}

 listAllContracts(){return this.db.prepare(`SELECT ct.*,c.full_name consumer_name,c.email consumer_email,c.phone consumer_phone,s.name supplier_name,s.inn,s.kpp,s.legal_address,s.bank_name,s.bik,s.corr_account,s.payment_account FROM contracts ct JOIN consumers c ON c.id=ct.consumer_id JOIN suppliers s ON s.id=ct.supplier_id ORDER BY c.full_name`).all();}
 listClaims(){return this.db.prepare(`SELECT cl.*,c.full_name consumer_name,c.email consumer_email,ct.contract_number,ct.kp_number,ct.premises_address,s.name supplier_name FROM claims cl JOIN contracts ct ON ct.id=cl.contract_id JOIN consumers c ON c.id=ct.consumer_id JOIN suppliers s ON s.id=ct.supplier_id ORDER BY cl.id DESC`).all();}
 createClaim(v){const contract=this.db.prepare('SELECT id FROM contracts WHERE id=?').get(v.contract_id);if(!contract)throw new Error('Договорная связь не найдена');const debt=Number(v.debt||0),penalty=Number(v.penalty||0);if(!Number.isFinite(debt)||!Number.isFinite(penalty)||debt<0||penalty<0)throw new Error('Суммы должны быть неотрицательными числами');const total=debt+penalty;const r=this.db.prepare(`INSERT INTO claims(contract_id,debt,penalty,total,period,status,claim_ref,period_start,period_end) VALUES(?,?,?,?,?,'draft',?,?,?)`).run(v.contract_id,debt,penalty,v.period||'',v.claim_ref||'',v.period_start||'',v.period_end||'');this.event(r.lastInsertRowid,'created','Черновик претензии создан');return Number(r.lastInsertRowid);}
 getClaim(id){return this.db.prepare(`SELECT cl.*,ct.consumer_id,ct.supplier_id,ct.contract_number,ct.kp_number,ct.premises_address, c.full_name consumer_name,c.email consumer_email,c.phone consumer_phone,c.notes consumer_notes,s.name supplier_name,s.inn,s.kpp,s.ogrn,s.legal_address,s.bank_name,s.bik,s.corr_account,s.payment_account,s.email supplier_email,s.phone supplier_phone FROM claims cl JOIN contracts ct ON ct.id=cl.contract_id JOIN consumers c ON c.id=ct.consumer_id JOIN suppliers s ON s.id=ct.supplier_id WHERE cl.id=?`).get(id);}
 event(id,type,details=''){this.db.prepare('INSERT INTO claim_events(claim_id,event_type,details) VALUES(?,?,?)').run(id,type,details);}
 setClaimFiles(id,docx,pdf){this.db.prepare("UPDATE claims SET document_docx=?,document_pdf=?,status='generated' WHERE id=?").run(docx||'',pdf||'',id);this.event(id,'generated','Созданы документы Word/PDF');}
 markPreviewed(id){this.db.prepare("UPDATE claims SET previewed_at=CURRENT_TIMESTAMP,status='previewed' WHERE id=?").run(id);this.event(id,'previewed','Пользователь открыл предпросмотр');}
 approveClaim(id){const c=this.getClaim(id);if(!c||!c.previewed_at)throw new Error('Сначала откройте предпросмотр претензии');this.db.prepare("UPDATE claims SET approved_at=CURRENT_TIMESTAMP,status='approved' WHERE id=?").run(id);this.event(id,'approved','Пользователь подтвердил претензию к отправке');}
 getSupplierSignatories(supplierId){return this.db.prepare('SELECT * FROM claim_signatories WHERE supplier_id=? ORDER BY is_default DESC,full_name').all(supplierId);}
 saveSignatory(v){if(v.id){this.db.prepare('UPDATE claim_signatories SET full_name=?,position=?,authority=?,signature_text=?,is_default=? WHERE id=?').run(v.full_name,v.position||'',v.authority||'',v.signature_text||'',v.is_default?1:0,v.id);return v.id;}return Number(this.db.prepare('INSERT INTO claim_signatories(supplier_id,full_name,position,authority,signature_text,is_default) VALUES(?,?,?,?,?,?)').run(v.supplier_id,v.full_name,v.position||'',v.authority||'',v.signature_text||'',v.is_default?1:0).lastInsertRowid);}
 setClaimSignatory(claimId,signatoryId){this.db.prepare('UPDATE claims SET signatory_id=? WHERE id=?').run(signatoryId,claimId);this.event(claimId,'signatory','Изменён подписант');}
 recordSend(claimId,recipient,entryId,status='sent',error=''){const c=this.getClaim(claimId);if(!c||c.status!=='approved')throw new Error('Отправка разрешена только после предпросмотра и подтверждения');const existing=this.db.prepare("SELECT id FROM sends WHERE claim_id=? AND lower(recipient)=lower(?) AND status IN ('sent','queued')").get(claimId,recipient);if(existing)throw new Error('Эта претензия уже отправлялась этому получателю. Повторная отправка заблокирована.');const id=this.db.prepare('INSERT INTO sends(claim_id,recipient,outlook_entry_id,status,error) VALUES(?,?,?,?,?)').run(claimId,recipient,entryId||'',status,error||'').lastInsertRowid;this.db.prepare("UPDATE claims SET status='sent' WHERE id=?").run(claimId);this.event(claimId,'sent',`Отправлено на ${recipient}`);return Number(id);}
 listSends(){return this.db.prepare(`SELECT se.*,cl.id claim_id,c.full_name consumer_name,s.name supplier_name FROM sends se JOIN claims cl ON cl.id=se.claim_id JOIN contracts ct ON ct.id=cl.contract_id JOIN consumers c ON c.id=ct.consumer_id JOIN suppliers s ON s.id=ct.supplier_id ORDER BY se.id DESC`).all();}
 audit(entityType,entityId,action,details=''){this.db.prepare('INSERT INTO audit_log(entity_type,entity_id,action,details) VALUES(?,?,?,?)').run(entityType,entityId,action,details);}
 auditList(){return this.db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 500').all();}
 async backup(target){await this.db.backup(target);return target;}
 close(){this.db.close();}
}
module.exports={AppDatabase};
