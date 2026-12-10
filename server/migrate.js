
require('dotenv').config();

const Database = require('better-sqlite3');
const { Pool } = require('pg');
const path = require('path');

const sqlite = new Database(path.join(__dirname, 'fintrack.db'), {
    readonly: true
});

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

const tables = [
    'users',
    'wallets',
    'transactions',
    'wallet_ledger',
    'transfers',
    'budgets',
    'risk_flags',
    'audit_events',
    'support_cases'
];

async function migrate() {
    const client = await pool.connect();

    try {
        if (!process.env.DATABASE_URL) {
            throw new Error('DATABASE_URL is missing from .env');
        }

        console.log('Checking Neon database...');

        // Stop if any destination table already contains data.
        for (const table of tables) {
            const result = await client.query(
                `SELECT COUNT(*) FROM ${table}`
            );

            if (Number(result.rows[0].count) > 0) {
                throw new Error(
                    `Neon table ${table} is not empty. Migration stopped.`
                );
            }
        }

        await client.query('BEGIN');

        for (const table of tables) {
            const rows = sqlite.prepare(
                `SELECT * FROM ${table} ORDER BY id`
            ).all();

            for (const row of rows) {
                const columns = Object.keys(row);
                const values = Object.values(row);

                const columnNames = columns
                    .map(column => `"${column}"`)
                    .join(', ');

                const placeholders = values
                    .map((_, index) => `$${index + 1}`)
                    .join(', ');

                await client.query(
                    `INSERT INTO ${table} (${columnNames})
                     VALUES (${placeholders})`,
                    values
                );
            }

            console.log(`${table}: ${rows.length} records copied`);
        }

        // Reset PostgreSQL ID sequences.
        for (const table of tables) {
            await client.query(`
                SELECT setval(
                    pg_get_serial_sequence('${table}', 'id'),
                    COALESCE((SELECT MAX(id) FROM ${table}), 1),
                    EXISTS(SELECT 1 FROM ${table})
                )
            `);
        }

        await client.query('COMMIT');

        console.log('\nMigration completed successfully!');

    } catch (error) {
        await client.query('ROLLBACK');
        console.error('\nMigration failed:', error.message);
        console.log('Changes were rolled back in Neon.');

    } finally {
        client.release();
        sqlite.close();
        await pool.end();
    }
}

migrate();
