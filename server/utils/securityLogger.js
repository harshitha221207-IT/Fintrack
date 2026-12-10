
const pool = require('../database-pg');

// Record an audit event
async function recordAudit(
    actorId,
    action,
    entityType,
    entityId,
    outcome = 'success'
) {
    try {
        await pool.query(
            `INSERT INTO audit_events
             (actor_id, action, entity_type, entity_id, outcome)
             VALUES ($1, $2, $3, $4, $5)`,
            [actorId, action, entityType, entityId, outcome]
        );
    } catch (error) {
        console.error('Audit logging error:', error);
        throw error;
    }
}

// Check transaction risk
async function checkTransactionRisk(
    transactionId,
    userId,
    amountInPaise
) {
    const flags = [];

    if (Number(amountInPaise) >= 5000000) {
        flags.push({
            rule_code: 'HIGH_VALUE_TRANSACTION',
            severity: 'high'
        });
    }

    const recentTransactions = await pool.query(
        `SELECT COUNT(*) AS total
         FROM transactions
         WHERE user_id = $1
         AND created_at >= NOW() - INTERVAL '10 minutes'`,
        [userId]
    );

    if (Number(recentTransactions.rows[0].total) >= 5) {
        flags.push({
            rule_code: 'RAPID_TRANSACTIONS',
            severity: 'medium'
        });
    }

    for (const flag of flags) {
        await pool.query(
            `INSERT INTO risk_flags
             (transaction_id, rule_code, severity)
             VALUES ($1, $2, $3)
             ON CONFLICT (transaction_id, rule_code) DO NOTHING`,
            [transactionId, flag.rule_code, flag.severity]
        );
    }

    return flags;
}

module.exports = {
    recordAudit,
    checkTransactionRisk
};
