ALTER TABLE business ADD COLUMN settings TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(settings));
CREATE TABLE customer(
 id TEXT PRIMARY KEY, business TEXT NOT NULL REFERENCES business(id), name TEXT NOT NULL,
 details TEXT NOT NULL CHECK(json_valid(details)), archived INTEGER NOT NULL CHECK(archived IN(0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE INDEX customer_search ON customer(business,archived,name COLLATE NOCASE);
CREATE TABLE item(
 id TEXT PRIMARY KEY, business TEXT NOT NULL REFERENCES business(id), name TEXT NOT NULL, sku TEXT COLLATE NOCASE NOT NULL,
 details TEXT NOT NULL CHECK(json_valid(details)), archived INTEGER NOT NULL CHECK(archived IN(0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE UNIQUE INDEX sku_unique ON item(business,sku) WHERE sku<>'';
CREATE TABLE series(
 business TEXT NOT NULL REFERENCES business(id), prefix TEXT NOT NULL, next INTEGER NOT NULL CHECK(next>0), PRIMARY KEY(business,prefix)
) STRICT;
CREATE TABLE document(
 id TEXT PRIMARY KEY, business TEXT NOT NULL REFERENCES business(id), customer TEXT NOT NULL REFERENCES customer(id),
 kind TEXT NOT NULL CHECK(kind IN('Invoice','Quotation')), number TEXT, status TEXT NOT NULL,
 issued TEXT NOT NULL, due TEXT NOT NULL CHECK(due>=issued), source TEXT UNIQUE REFERENCES document(id),
 header TEXT NOT NULL CHECK(json_valid(header)), totals TEXT NOT NULL CHECK(json_valid(totals)),
 total INTEGER NOT NULL CHECK(total>=0 AND total=json_extract(totals,'$.total')),
 reason TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(business,number), CHECK((status='Draft')=(number IS NULL)),
 CHECK(status='Draft' OR (kind='Invoice' AND status IN('Issued','Voided')) OR
 (kind='Quotation' AND status IN('Sent','Accepted','Rejected','Converted')))
) STRICT;
CREATE INDEX by_customer ON document(customer,status,due);
CREATE TABLE line(
 document TEXT NOT NULL REFERENCES document(id), position INTEGER NOT NULL, item TEXT REFERENCES item(id),
 detail TEXT NOT NULL CHECK(json_valid(detail)), PRIMARY KEY(document,position)
) STRICT;
CREATE TABLE payment(
 id TEXT PRIMARY KEY, document TEXT NOT NULL REFERENCES document(id), amount INTEGER NOT NULL CHECK(amount>0),
 paid TEXT NOT NULL, method TEXT NOT NULL, reference TEXT NOT NULL, notes TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE INDEX payments_by_invoice ON payment(document,paid);
CREATE TABLE reversal(
 payment TEXT PRIMARY KEY REFERENCES payment(id), reason TEXT NOT NULL CHECK(length(trim(reason))>0),
 reversed TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE audit(
 version INTEGER PRIMARY KEY AUTOINCREMENT, business TEXT NOT NULL REFERENCES business(id),
 operation TEXT NOT NULL UNIQUE, digest BLOB NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE VIEW balances AS SELECT document,sum(amount) AS collected FROM payment
 LEFT JOIN reversal ON reversal.payment=payment.id WHERE reversal.payment IS NULL GROUP BY document;
CREATE TRIGGER currency_lock BEFORE UPDATE OF currency ON business WHEN old.currency<>new.currency
 AND (EXISTS(SELECT 1 FROM document) OR EXISTS(SELECT 1 FROM item)) BEGIN SELECT raise(ABORT,'locked'); END;
CREATE TRIGGER immutable_document BEFORE UPDATE ON document WHEN old.status<>'Draft' AND
 (old.number IS NOT new.number OR old.customer<>new.customer OR old.header<>new.header OR old.kind<>new.kind
 OR old.issued<>new.issued OR old.due<>new.due OR old.totals<>new.totals OR old.source IS NOT new.source
 OR NOT ((old.status='Sent' AND new.status IN('Accepted','Rejected')) OR (old.status='Accepted' AND new.status='Converted')
 OR (old.status='Issued' AND new.status='Voided' AND length(trim(coalesce(new.reason,'')))>0 AND
 coalesce((SELECT collected FROM balances WHERE document=old.id),0)=0)))
 BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER no_doc_delete BEFORE DELETE ON document BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER line_add BEFORE INSERT ON line WHEN (SELECT status FROM document WHERE id=new.document)<>'Draft' BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER line_edit BEFORE UPDATE ON line BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER line_remove BEFORE DELETE ON line WHEN (SELECT status FROM document WHERE id=old.document)<>'Draft' BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER payment_limit BEFORE INSERT ON payment WHEN NOT EXISTS(
 SELECT 1 FROM document d LEFT JOIN balances b ON b.document=d.id WHERE d.id=new.document AND d.status='Issued'
 AND new.amount<=d.total-coalesce(b.collected,0) AND new.paid>=d.issued)
 BEGIN SELECT raise(ABORT,'balance'); END;
CREATE TRIGGER payment_UPDATE BEFORE UPDATE ON payment BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER payment_DELETE BEFORE DELETE ON payment BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER reversal_UPDATE BEFORE UPDATE ON reversal BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER reversal_DELETE BEFORE DELETE ON reversal BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER audit_UPDATE BEFORE UPDATE ON audit BEGIN SELECT raise(ABORT,'immutable'); END;
CREATE TRIGGER audit_DELETE BEFORE DELETE ON audit BEGIN SELECT raise(ABORT,'immutable'); END;
PRAGMA user_version=2;
