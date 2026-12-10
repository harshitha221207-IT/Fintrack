
const db = require('../database');

// Prevent duplicate risk flags for the same rule and transaction
db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS
    idx_risk_transaction_rule
    ON risk_flags(transaction_id, rule_code)
`);

// Record an activity in the audit log
function recordAudit(actorId, action, entityType, entityId, outcome = 'success') {
    db.prepare(`
        INSERT INTO audit_events
        (actor_id, action, entity_type, entity_id, outcome)
        VALUES (?, ?, ?, ?, ?)
    `).run(
        actorId || null,
        action,
        entityType,
        entityId || null,
        outcome
    );
}

// Check a transaction for suspicious activity
function checkTransactionRisk(transactionId, userId, amountInPaise) {
    const flags = [];

    // Rule 1: High-value transaction (₹50,000 or above)
    if (amountInPaise >= 5000000) {
        flags.push({
            rule_code: 'HIGH_VALUE_TRANSACTION',
            severity: 'high'
        });
    }

    // Rule 2: Five or more transactions within 10 minutes
    const recentTransactions = db.prepare(`
        SELECT COUNT(*) AS total
        FROM transactions
        WHERE user_id = ?
        AND created_at >= datetime('now', '-10 minutes')
    `).get(userId);

    if (recentTransactions.total >= 5) {
        flags.push({
            rule_code: 'RAPID_TRANSACTIONS',
            severity: 'medium'
        });
    }

    // Save detected risk flags
    const insertFlag = db.prepare(`
        INSERT OR IGNORE INTO risk_flags
        (transaction_id, rule_code, severity)
        VALUES (?, ?, ?)
    `);

    for (const flag of flags) {
        insertFlag.run(
            transactionId,
            flag.rule_code,
            flag.severity
        );
    }

    return flags;
}

module.exports = {
    recordAudit,
    checkTransactionRisk
};
