
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../database');
const authenticateToken = require('../middleware/authMiddleware');

const router = express.Router();

// ==========================================
// USER REGISTRATION API
// ==========================================
router.post('/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;

        // Validate input
        if (!name || !email || !password) {
            return res.status(400).json({
                message: 'All fields are required'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: 'Password must contain at least 8 characters'
            });
        }

        // Check if email already exists
        const existingUser = db.prepare(
            'SELECT id FROM users WHERE email = ?'
        ).get(email.toLowerCase().trim());

        if (existingUser) {
            return res.status(409).json({
                message: 'Email already registered'
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Save user
        const result = db.prepare(`
            INSERT INTO users (name, email, password)
            VALUES (?, ?, ?)
        `).run(
            name.trim(),
            email.toLowerCase().trim(),
            hashedPassword
        );

        // Create wallet for the new user
        db.prepare(`
            INSERT INTO wallets (user_id, balance)
            VALUES (?, 0)
        `).run(result.lastInsertRowid);

        res.status(201).json({
            message: 'Registration successful!',
            userId: result.lastInsertRowid
        });

    } catch (error) {
        console.error('Registration error:', error);

        res.status(500).json({
            message: 'Something went wrong during registration'
        });
    }
});


// ==========================================
// USER LOGIN API
// ==========================================
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Validate input
        if (!email || !password) {
            return res.status(400).json({
                message: 'Email and password are required'
            });
        }

        // Find user
        const user = db.prepare(
            'SELECT * FROM users WHERE email = ?'
        ).get(email.toLowerCase().trim());

        if (!user) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        // Compare password
        const isPasswordValid = await bcrypt.compare(
            password,
            user.password
        );

        if (!isPasswordValid) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        // Generate JWT token
        const token = jwt.sign(
            {
                id: user.id,
                email: user.email,
                role: user.role || 'customer'
            },
            process.env.JWT_SECRET || 'fintrack_secret_key',
            { expiresIn: '1d' }
        );

        res.status(200).json({
            message: 'Login successful!',
            token: token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role || 'customer'
            }
        });

    } catch (error) {
        console.error('Login error:', error);

        res.status(500).json({
            message: 'Something went wrong during login'
        });
    }
});


// ==========================================
// PROTECTED USER PROFILE API
// ==========================================
router.get('/profile', authenticateToken, (req, res) => {
    try {
        const user = db.prepare(
            'SELECT id, name, email, role FROM users WHERE id = ?'
        ).get(req.user.id);

        if (!user) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        res.status(200).json({
            message: 'Profile fetched successfully!',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role || 'customer'
            }
        });

    } catch (error) {
        console.error('Profile error:', error);

        res.status(500).json({
            message: 'Something went wrong while fetching profile'
        });
    }
});

module.exports = router;
