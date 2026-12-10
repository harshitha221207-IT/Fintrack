
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../database-pg');
const authenticateToken = require('../middleware/authMiddleware');

const router = express.Router();

// USER REGISTRATION
router.post('/register', async (req, res) => {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
        return res.status(400).json({
            message: 'All fields are required'
        });
    }

    if (typeof name !== 'string' ||
        typeof email !== 'string' ||
        typeof password !== 'string') {
        return res.status(400).json({
            message: 'Invalid input'
        });
    }

    if (password.length < 8) {
        return res.status(400).json({
            message: 'Password must contain at least 8 characters'
        });
    }

    const normalizedEmail = email.toLowerCase().trim();

    if (!normalizedEmail || !name.trim()) {
        return res.status(400).json({
            message: 'Name and email cannot be empty'
        });
    }

    let client;
    let transactionStarted = false;

    try {
        const hashedPassword = await bcrypt.hash(password, 10);

        client = await pool.connect();

        await client.query('BEGIN');
        transactionStarted = true;

        const result = await client.query(
            `INSERT INTO users (name, email, password)
             VALUES ($1, $2, $3)
             RETURNING id`,
            [name.trim(), normalizedEmail, hashedPassword]
        );

        const userId = Number(result.rows[0].id);

        await client.query(
            `INSERT INTO wallets (user_id, balance)
             VALUES ($1, 0)`,
            [userId]
        );

        await client.query('COMMIT');
        transactionStarted = false;

        return res.status(201).json({
            message: 'Registration successful!',
            userId
        });

    } catch (error) {
        if (client && transactionStarted) {
            await client.query('ROLLBACK');
        }

        if (error.code === '23505') {
            return res.status(409).json({
                message: 'Email already registered'
            });
        }

        console.error('Registration error:', error);

        return res.status(500).json({
            message: 'Something went wrong during registration'
        });

    } finally {
        if (client) client.release();
    }
});

// USER LOGIN
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: 'Email and password are required'
            });
        }

        const result = await pool.query(
            `SELECT id, name, email, password, role
             FROM users
             WHERE email = $1`,
            [email.toLowerCase().trim()]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        const isPasswordValid = await bcrypt.compare(
            password,
            user.password
        );

        if (!isPasswordValid) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET is not configured');
        }

        const userId = Number(user.id);

        const token = jwt.sign(
            {
                id: userId,
                email: user.email,
                role: user.role || 'customer'
            },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        return res.status(200).json({
            message: 'Login successful!',
            token,
            user: {
                id: userId,
                name: user.name,
                email: user.email,
                role: user.role || 'customer'
            }
        });

    } catch (error) {
        console.error('Login error:', error);

        return res.status(500).json({
            message: 'Something went wrong during login'
        });
    }
});

// USER PROFILE
router.get('/profile', authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, name, email, role
             FROM users
             WHERE id = $1`,
            [req.user.id]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        return res.status(200).json({
            message: 'Profile fetched successfully!',
            user: {
                id: Number(user.id),
                name: user.name,
                email: user.email,
                role: user.role || 'customer'
            }
        });

    } catch (error) {
        console.error('Profile error:', error);

        return res.status(500).json({
            message: 'Something went wrong while fetching profile'
        });
    }
});

module.exports = router;
