# Fintrack
Personal Finance Management System
# 💰 FinTrack – Personal Finance Management System

**Track Your Money. Manage Your Future.**

FinTrack is a full-stack personal finance management application that helps users manage their finances efficiently through wallet management, money transfers, transaction tracking, and monthly budgeting.

The application is designed with a focus on secure financial operations, transaction consistency, and user-friendly financial management.

## 🚀 Features

### 👤 User Authentication
- User registration and login.
- Secure password hashing.
- JWT-based authentication.
- User profile management.

### 💳 Wallet Management
- View wallet balance.
- Add funds to wallet.
- Track wallet transactions.
- Maintain credit and debit records.

### 💸 Money Transfers
- Transfer money between registered users.
- Secure transfer processing.
- Idempotency key support to prevent duplicate transfers.
- Transfer receipts.
- Risk flag monitoring.

### 📊 Transaction Management
- Add, update, and delete transactions.
- View transaction history.
- Income and expense tracking.
- Transaction categorization.
- Transaction reversal functionality.
- Financial summaries.

### 🎯 Budget Management
- Create monthly budgets.
- Set category-wise spending limits.
- Track monthly expenses.
- Monitor budget utilization.

### 🔐 Security
- JWT-based authentication.
- Password hashing using bcrypt.
- Protected API routes.
- Transaction consistency.
- Audit event tracking.
- Risk monitoring.

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| React.js | Frontend |
| Vite | Frontend tooling |
| Node.js | Backend runtime |
| Express.js | Backend framework |
| SQLite | Database |
| better-sqlite3 | Database connectivity |
| JavaScript | Programming language |
| JWT | Authentication |
| bcryptjs | Password security |
| Postman | API testing |

## 📁 Project Structure

```text
FinTrack/
│
├── src/                  # Frontend source code
├── public/               # Static assets
├── routes/               # Backend API routes
├── middleware/           # Authentication middleware
├── database.js           # Database configuration
├── server.js             # Backend entry point
├── index.html            # Frontend HTML
├── vite.config.js        # Vite configuration
├── package.json          # Project dependencies
├── package-lock.json
├── .gitignore
└── README.md
```

## ⚙️ Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/YOUR-USERNAME/fintrack.git
```

### 2. Navigate to the project directory

```bash
cd fintrack
```

### 3. Install dependencies

```bash
npm install
```

### 4. Start the backend server

```bash
node server.js
```

The backend runs at:

`http://localhost:5000`

### 5. Start the frontend

Open another terminal in the project directory:

```bash
npm run dev
```

The frontend runs at:

`http://localhost:5173`

## 🔗 API Modules

| Endpoint | Functionality |
|---|---|
| `/api/auth` | Authentication and user profiles |
| `/api/wallet` | Wallet and fund management |
| `/api/transactions` | Transaction management |
| `/api/transfers` | Money transfers |
| `/api/budgets` | Budget management |

## 🎯 Project Objective

The objective of FinTrack is to build a centralized financial management platform that allows users to monitor their income, expenses, wallet balance, transfers, and budgets efficiently.

## 🔮 Future Enhancements

- Financial analytics and visual dashboards.
- Advanced spending insights.
- Improved fraud detection.
- Administrator dashboard.
- Support executive dashboard.
- Enhanced mobile responsiveness.

## 👩‍💻 Project

Developed as a full-stack development project using React, Node.js, Express.js, and SQLite.

---

**FinTrack – Track Your Money. Manage Your Future.**
