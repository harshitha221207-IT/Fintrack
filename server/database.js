
const Database = require('better-sqlite3');

// Create or connect to the database
const db = new Database('fintrack.db');

// Enable foreign key support
db.pragma('foreign_keys = ON');

console.log('FinTrack database connected successfully!');

// Create Users table
db.prepare(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'customer',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`).run();

console.log('Users table created successfully!');

module.exports = db;
//wallets table
db.prepare(`
    CREATE TABLE IF NOT EXISTS wallets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER UNIQUE NOT NULL,
        balance INTEGER DEFAULT 0,
        currency TEXT DEFAULT 'INR',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
    )
`).run();

console.log('Wallets table created successfully!');

// WALLET LEDGER TABLE
db.prepare(`
    CREATE TABLE IF NOT EXISTS wallet_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wallet_id INTEGER NOT NULL,
        transaction_id INTEGER,
        entry_type TEXT NOT NULL CHECK(entry_type IN ('credit', 'debit')),
        amount INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        description TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (wallet_id) REFERENCES wallets(id),
        FOREIGN KEY (transaction_id) REFERENCES transactions(id)
    )
`).run();

console.log('Wallet Ledger table created successfully!');

//transaction table
db.prepare(`
    CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        category TEXT NOT NULL,
        amount INTEGER NOT NULL,
        description TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
    )
`).run();

console.log('Transactions table created successfully!');
// Transaction reversal support
const transactionColumns = db.pragma('table_info(transactions)');

if (!transactionColumns.some(column => column.name === 'reversal_of')) {
    db.exec(`
        ALTER TABLE transactions
        ADD COLUMN reversal_of INTEGER
    `);
}

db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS
    idx_transactions_reversal_of
    ON transactions(reversal_of)
    WHERE reversal_of IS NOT NULL
`);

console.log('Transaction reversal setup completed!');
//transfers table
db.prepare(`
    CREATE TABLE IF NOT EXISTS transfers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id INTEGER NOT NULL,
        receiver_id INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT DEFAULT 'completed',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sender_id) REFERENCES users(id),
        FOREIGN KEY (receiver_id) REFERENCES users(id)
    )
`).run();

console.log('Transfers table created successfully!');

// TRANSFER IDEMPOTENCY MIGRATION
const transferColumns = db.pragma('table_info(transfers)');

if (!transferColumns.some(column => column.name === 'idempotency_key')) {
    db.exec(`
        ALTER TABLE transfers
        ADD COLUMN idempotency_key TEXT
    `);
}

// Prevent duplicate idempotency keys
db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS
    idx_transfers_idempotency_key
    ON transfers(idempotency_key)
    WHERE idempotency_key IS NOT NULL
`);

console.log('Transfer idempotency setup completed!');

//Budgets table
db.prepare(`
    CREATE TABLE IF NOT EXISTS budgets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        month TEXT NOT NULL,
        category TEXT NOT NULL,
        limit_minor_units INTEGER NOT NULL,
        spent_minor_units INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, month, category),
        FOREIGN KEY (user_id) REFERENCES users(id)
    )
`).run();

console.log('Budgets table created successfully!');


// RISK FLAGS TABLE
db.prepare(`
    CREATE TABLE IF NOT EXISTS risk_flags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id INTEGER NOT NULL,
        rule_code TEXT NOT NULL,
        severity TEXT NOT NULL,
        review_status TEXT DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (transaction_id) REFERENCES transactions(id)
    )
`).run();

console.log('Risk flags table created successfully!');


// AUDIT EVENTS TABLE
db.prepare(`
    CREATE TABLE IF NOT EXISTS audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id INTEGER,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id INTEGER,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        outcome TEXT NOT NULL,
        FOREIGN KEY (actor_id) REFERENCES users(id)
    )
`).run();

console.log('Audit events table created successfully!');

// SUPPORT CASES TABLE
db.prepare(`
    CREATE TABLE IF NOT EXISTS support_cases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER NOT NULL,
        subject TEXT NOT NULL,
        description TEXT NOT NULL,
        priority TEXT DEFAULT 'medium'
            CHECK(priority IN ('low', 'medium', 'high')),
        status TEXT DEFAULT 'open'
            CHECK(status IN ('open', 'in_progress', 'resolved', 'closed')),
        assigned_to INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (customer_id) REFERENCES users(id),
        FOREIGN KEY (assigned_to) REFERENCES users(id)
    )
`).run();

console.log('Support Cases table created successfully!');
