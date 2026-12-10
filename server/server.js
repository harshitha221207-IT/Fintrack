
const express = require('express');
const cors = require('cors');
const db = require('./database');
const app = express();
const authRoutes = require('./routes/auth');
const transactionRoutes = require('./routes/transactionRoutes');
const budgetRoutes = require('./routes/budgetRoutes');
const transferRoutes = require('./routes/transferRoutes');
const walletRoutes = require('./routes/walletRoutes');
const adminRoutes = require('./routes/adminRoutes');
const supportRoutes = require('./routes/supportRoutes');
// Middleware
app.use(cors());
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/transfers', transferRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);
// Test API
app.get('/', (req, res) => {
    res.send('Welcome to FinTrack Backend!');
});

// Start server
const PORT = 5000;

app.listen(PORT, () => {
    console.log(`FinTrack server running on http://localhost:${PORT}`);
});
