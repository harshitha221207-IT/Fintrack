
require('dotenv').config();

const express = require('express');
const cors = require('cors');

const app = express();

// Routes
const authRoutes = require('./routes/auth');
const transactionRoutes = require('./routes/transactionRoutes');
const budgetRoutes = require('./routes/budgetRoutes');
const transferRoutes = require('./routes/transferRoutes');
const walletRoutes = require('./routes/walletRoutes');
const adminRoutes = require('./routes/adminRoutes');
const supportRoutes = require('./routes/supportRoutes');

// Middleware
const allowedOrigins = process.env.CLIENT_URL
    ? process.env.CLIENT_URL.split(',').map(origin => origin.trim())
    : true;

app.use(cors({
    origin: allowedOrigins
}));

app.use(express.json());

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/transfers', transferRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);

// Backend health check
app.get('/', (req, res) => {
    res.status(200).json({
        message: 'Welcome to FinTrack Backend!',
        status: 'running'
    });
});

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`FinTrack server running on port ${PORT}`);
});
