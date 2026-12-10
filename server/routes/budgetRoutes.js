
const express = require('express');
const pool = require('../database-pg');
const authenticateToken = require('../middleware/authMiddleware');

const router = express.Router();

// Calculate spending for a category and month
async function getExistingSpending(userId, category, month) {
    const result = await pool.query(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM transactions
         WHERE user_id = $1
         AND category = $2
         AND type = 'Expense'
         AND TO_CHAR(created_at, 'YYYY-MM') = $3`,
        [userId, category, month]
    );

    return Number(result.rows[0].total);
}

// Format budget response
function formatBudget(budget) {
    const limit = Number(budget.limit_minor_units);
    const spent = Number(budget.spent_minor_units);
    const remaining = Math.max(0, limit - spent);
    const percentage = limit > 0 ? (spent / limit) * 100 : 0;

    let alert = 'normal';

    if (percentage >= 100) {
        alert = 'exceeded';
    } else if (percentage >= 80) {
        alert = 'warning';
    }

    return {
        id: budget.id,
        month: budget.month,
        category: budget.category,
        budget_limit: limit / 100,
        spent: spent / 100,
        remaining: remaining / 100,
        percentage_used: Number(percentage.toFixed(2)),
        alert
    };
}

// Add a budget
router.post('/add', authenticateToken, async (req, res) => {
    try {
        const { month, category, limit } = req.body;
        const userId = Number(req.user.id);
        const budgetLimit = Number(limit);

        if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
            return res.status(400).json({
                message: 'Enter a valid month in YYYY-MM format.'
            });
        }

        if (!category || typeof category !== 'string' || !category.trim()) {
            return res.status(400).json({
                message: 'Category is required.'
            });
        }

        if (!Number.isFinite(budgetLimit) || budgetLimit <= 0 ||
            !Number.isSafeInteger(Math.round(budgetLimit * 100))) {
            return res.status(400).json({
                message: 'Enter a valid positive budget limit.'
            });
        }

        const limitInPaise = Math.round(budgetLimit * 100);

        const spent = await getExistingSpending(
            userId,
            category.trim(),
            month
        );

        const result = await pool.query(
            `INSERT INTO budgets
             (user_id, month, category, limit_minor_units, spent_minor_units)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [userId, month, category.trim(), limitInPaise, spent]
        );

        return res.status(201).json({
            message: 'Budget added successfully!',
            budget: formatBudget(result.rows[0])
        });

    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({
                message: 'A budget already exists for this category and month.'
            });
        }

        console.error('Add budget error:', error);
        return res.status(500).json({
            message: 'Server error while adding budget.'
        });
    }
});

// Get all budgets
router.get('/all', authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT *
             FROM budgets
             WHERE user_id = $1
             ORDER BY month DESC, category ASC`,
            [Number(req.user.id)]
        );

        return res.json({
            budgets: result.rows.map(formatBudget)
        });

    } catch (error) {
        console.error('Get budgets error:', error);
        return res.status(500).json({
            message: 'Server error while fetching budgets.'
        });
    }
});

// Update a budget
router.put('/update/:id', authenticateToken, async (req, res) => {
    try {
        const budgetId = Number(req.params.id);
        const userId = Number(req.user.id);
        const { month, category, limit } = req.body;
        const budgetLimit = Number(limit);

        if (!Number.isInteger(budgetId) || budgetId <= 0) {
            return res.status(400).json({
                message: 'Invalid budget ID.'
            });
        }

        if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
            return res.status(400).json({
                message: 'Enter a valid month in YYYY-MM format.'
            });
        }

        if (!category || typeof category !== 'string' || !category.trim()) {
            return res.status(400).json({
                message: 'Category is required.'
            });
        }

        if (!Number.isFinite(budgetLimit) || budgetLimit <= 0 ||
            !Number.isSafeInteger(Math.round(budgetLimit * 100))) {
            return res.status(400).json({
                message: 'Enter a valid positive budget limit.'
            });
        }

        const categoryName = category.trim();
        const limitInPaise = Math.round(budgetLimit * 100);

        const spent = await getExistingSpending(
            userId,
            categoryName,
            month
        );

        const result = await pool.query(
            `UPDATE budgets
             SET month = $1,
                 category = $2,
                 limit_minor_units = $3,
                 spent_minor_units = $4
             WHERE id = $5 AND user_id = $6
             RETURNING *`,
            [month, categoryName, limitInPaise, spent, budgetId, userId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                message: 'Budget not found.'
            });
        }

        return res.json({
            message: 'Budget updated successfully!',
            budget: formatBudget(result.rows[0])
        });

    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({
                message: 'A budget already exists for this category and month.'
            });
        }

        console.error('Update budget error:', error);
        return res.status(500).json({
            message: 'Server error while updating budget.'
        });
    }
});

// Delete a budget
router.delete('/delete/:id', authenticateToken, async (req, res) => {
    try {
        const budgetId = Number(req.params.id);

        if (!Number.isInteger(budgetId) || budgetId <= 0) {
            return res.status(400).json({
                message: 'Invalid budget ID.'
            });
        }

        const result = await pool.query(
            `DELETE FROM budgets
             WHERE id = $1 AND user_id = $2`,
            [budgetId, Number(req.user.id)]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                message: 'Budget not found.'
            });
        }

        return res.json({
            message: 'Budget deleted successfully!'
        });

    } catch (error) {
        console.error('Delete budget error:', error);
        return res.status(500).json({
            message: 'Server error while deleting budget.'
        });
    }
});

module.exports = router;
