# 🚀 SwiftGH Deliveries - Backend API

A comprehensive Node.js/Express backend API for a food delivery platform that connects customers with local shops and delivery personnel in Ghana.

## 📋 Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Features](#features)
- [API Endpoints](#api-endpoints)
- [Database Models](#database-models)
- [Authentication & Authorization](#authentication--authorization)
- [Setup & Installation](#setup--installation)
- [Environment Variables](#environment-variables)
- [API Documentation](#api-documentation)
- [Future Features](#future-features)

## 🎯 Overview

SwiftGH Deliveries backend provides a robust API for managing:
- **Restaurant Management**: Shop registration, menu management, area-based operations
- **Order Processing**: Regular orders and custom static orders
- **User Management**: Multi-role system (customers, shop owners, delivery personnel, superadmin)
- **Delivery Assignment**: Automatic assignment of orders to delivery personnel
- **Push Notifications**: Real-time notifications for order updates
- **Payment Integration**: Checkout session management

## 🛠 Tech Stack

- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: JWT (JSON Web Tokens)
- **File Upload**: Multer + Cloudinary
- **Validation**: Express-validator
- **Push Notifications**: Web Push API
- **Language**: TypeScript

## ✨ Features

### 🔐 Authentication & Authorization
- JWT-based authentication
- Role-based access control (RBAC)
- Password hashing with bcryptjs
- Protected routes with middleware

### 🏪 Restaurant Management
- Restaurant registration and profile management
- Menu item CRUD operations
- Area-based restaurant filtering
- Image upload to Cloudinary
- Cuisine categorization

### 📦 Order Management
- **Regular Orders**: From restaurant menus with cart functionality
- **Static Orders**: Custom orders for items not on menus
- Order status tracking (pending → placed → preparing → ready → delivered)
- **Smart Auto-Assignment**: Automatic delivery personnel assignment (prefers same area, falls back to random)
- Order history and tracking
- **Enhanced Order Details**: Explicit delivery and service fees

### 🚚 Delivery System
- Delivery personnel management
- **Intelligent Assignment Algorithm**: Area-based assignment with random fallback
- Order pickup and delivery tracking
- Delivery status updates
- **Weekly Payout System**: Automated calculation of delivery personnel earnings
- **Comprehensive Earnings**: Includes delivery fees, service fees, mobile money fees, and static order fees

### 💰 Financial Management
- **Dynamic Fee Configuration**: SuperAdmin can set delivery and service fee percentages
- **Weekly Payout Tracking**: Automated calculation and management of delivery personnel wages
- **Multi-Source Earnings**: 
  - 60% of delivery fees from regular orders
  - 60% of service fees from regular orders  
  - 60% of mobile money transaction fees
  - 60% of delivery fees from static orders
- **Payout Status Management**: SuperAdmin can mark payouts as paid/unpaid
- **Real-time Analytics**: Live dashboard with accurate financial data

### 📱 Mobile Money Services
- **Mobile Money Requests**: Users can request mobile money services
- **Auto-Assignment**: Delivery personnel automatically assigned to mobile money requests
- **Fee Calculation**: 3% transaction fee (capped at GHS 20)
- **Enhanced Delivery Details**: Street name and house number collection
- **Status Tracking**: Complete lifecycle from request to completion

### 👥 User Management
- Multi-role user system:
  - **Customers**: Browse, order, track, mobile money requests
  - **Shop Owners**: Manage restaurants and orders
  - **Delivery Personnel**: Manage assigned orders, track earnings
  - **Super Admin**: System administration, financial management, analytics
- User profile management
- Area-based user organization

### 🔔 Push Notifications
- Web Push API integration
- Real-time order notifications
- Subscription management

### 📊 Analytics & Reporting
- **Live Analytics Dashboard**: Real-time data from database
- **Multi-Period Views**: Today, week, month, year, all-time analytics
- **Comprehensive Metrics**: Orders, revenue, delivery earnings, shop earnings
- **Mobile Money Analytics**: Transaction volumes and fees
- **Delivery Personnel Analytics**: Individual and aggregate performance
- **Financial Transparency**: Complete breakdown of earnings and payouts

## 🗄 Database Models

### User Model
```typescript
{
  email: string (unique)
  name: string
  phoneNumber: string
  areaName: string
  streetName: string
  houseNumber: string
  passwordHash: string
  role: "customer" | "shop_owner" | "delivery" | "superadmin"
  pushSubscription: object
}
```

### Restaurant Model
```typescript
{
  restaurantName: string
  areaName: string
  cuisines: string[]
  menuItems: MenuItem[]
  imageUrl: string
  user: ObjectId (ref: User)
  isActive: boolean
}
```

### Order Model
```typescript
{
  restaurant: ObjectId (ref: Restaurant)
  user: ObjectId (ref: User)
  deliveryDetails: {
    email: string
    name: string
    phoneNumber: string
    areaName: string
    streetName: string
    houseNumber: string
  }
  cartItems: [{
    menuItemId: string
    name: string
    quantity: number
    price: number
  }]
  totalAmount: number
  deliveryPersonnel: ObjectId (ref: User)
  status: string
  rating: { score: number, comment: string }
}
```

### Static Order Model
```typescript
{
  staticOrder: string
  name: string
  phoneNumber: number
  location: string
  deliveryLocation: string
  additionalInfo: string
  status: string
  deliveryPersonnel: ObjectId (ref: User)
  createdAt: Date
  updatedAt: Date
}
```

### Mobile Money Request Model
```typescript
{
  user: ObjectId (ref: User)
  type: string
  network: string
  amount: number
  fee: number
  customerName: string
  phoneNumber: string
  areaName: string
  streetName: string
  houseNumber: string
  notes: string
  status: string
  deliveryPersonnel: ObjectId (ref: User)
  createdAt: Date
  updatedAt: Date
}
```

### Settings Model
```typescript
{
  deliveryFeePercentage: number (default: 60)
  serviceFeePercentage: number (default: 60)
  defaultDeliveryFee: number (default: 5)
  defaultServiceFeePercent: number (default: 0)
  mobileMoneyFeeSharePercentage: number (default: 60)
  effectiveFrom: Date
  updatedAt: Date
}
```

### Payout Model
```typescript
{
  deliveryPersonnel: ObjectId (ref: User)
  weekStart: Date
  weekEnd: Date
  amountDue: number
  currency: string (default: "GHS")
  isPaid: boolean (default: false)
  paidAt: Date
  breakdown: {
    ordersCount: number
    deliveryFeeShare: number
    serviceFeeShare: number
    mmFeeShare: number
    staticFeeShare: number
  }
  createdAt: Date
  updatedAt: Date
}
```

## 🔌 API Endpoints

### Authentication Routes (`/api/auth`)
- `POST /register` - User registration
- `POST /login` - User login
- `GET /me` - Get current user profile

### Restaurant Routes (`/api/restaurant`)
- `GET /areas` - Get all available areas
- `GET /areas/:areaName/shops` - Get shops by area
- `GET /search/:areaName` - Search restaurants by area
- `GET /:restaurantId` - Get restaurant details
- `GET /all` - Get all restaurants (admin only)

### Order Routes (`/api/order`)
- `POST /checkout` - Create checkout session
- `GET /my-orders` - Get user's orders
- `PATCH /:orderId/status` - Update order status

### Static Order Routes (`/api/make-request`)
- `POST /` - Create static order
- `GET /track` - Track orders by phone number
- `GET /admin-static-orders` - Get all static orders (admin)
- `PATCH /admin-static-orders/:orderId` - Update static order
- `PATCH /admin-static-orders/:orderId/reassign` - Reassign delivery personnel
- `GET /delivery-static-orders` - Get assigned static orders (delivery)
- `PATCH /delivery-static-orders/:orderId` - Update static order status (delivery)

### Mobile Money Routes (`/api/mobile-money`)
- `POST /` - Create mobile money request
- `GET /track` - Track requests by phone number
- `GET /my-requests` - Get user's mobile money requests
- `GET /assigned` - Get assigned mobile money requests (delivery)
- `PATCH /:requestId/status` - Update request status (delivery)

### Delivery Routes (`/api/delivery`)
- `GET /my-orders` - Get assigned orders
- `PATCH /:orderId/assign` - Self-assign order
- `PATCH /:orderId/reassign` - Reassign order
- `GET /payout/weekly` - Get weekly payout details

### Admin Routes (`/api/admin`)
- `GET /users` - Get all users
- `GET /restaurants` - Get all restaurants
- `PATCH /users/:userId/role` - Update user role
- `GET /settings` - Get system settings
- `PATCH /settings` - Update system settings
- `GET /payouts` - Get weekly payouts
- `PATCH /payouts/:payoutId/toggle-paid` - Toggle payout paid status
- `GET /analytics` - Get comprehensive analytics

## 🚀 Setup & Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd backend
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

4. **Start development server**
   ```bash
   npm run dev
   ```

5. **Build for production**
   ```bash
   npm run build
   npm start
   ```

6. **Seed database (optional)**
   ```bash
   npm run seed
   ```

## 🔧 Environment Variables

```env
# Database
MONGODB_URI=mongodb://localhost:27017/swiftgh-deliveries

# JWT
JWT_SECRET=your-jwt-secret-key

# Cloudinary
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret

# Push Notifications
VAPID_PUBLIC_KEY=your-vapid-public-key
VAPID_PRIVATE_KEY=your-vapid-private-key
VAPID_EMAIL=your-email@example.com

# Server
PORT=5000
NODE_ENV=development
```

## 💰 Financial System & Payouts

### How Delivery Personnel Earnings Work

The system automatically calculates weekly earnings for delivery personnel based on multiple revenue streams:

#### 1. **Regular Orders (Food Delivery)**
- **Delivery Fee Share**: 60% of the delivery fee charged to customers
- **Service Fee Share**: 60% of the service fee charged to customers
- **Default Values**: If no specific fees are set, uses GHS 5.00 delivery fee

#### 2. **Static Orders (Custom Delivery)**
- **Delivery Fee Share**: 60% of the default delivery fee (GHS 5.00 per order)
- **No Service Fee**: Static orders don't have service fees

#### 3. **Mobile Money Services**
- **Transaction Fee Share**: 60% of the mobile money transaction fee
- **Fee Calculation**: 3% of transaction amount, capped at GHS 20.00

#### 4. **Weekly Payout Calculation**
- **Period**: Monday 00:00 to Saturday 23:59
- **Formula**: `(Delivery Fees × 60%) + (Service Fees × 60%) + (MM Fees × 60%) + (Static Fees × 60%)`
- **Status Tracking**: SuperAdmin can mark payouts as paid/unpaid
- **Real-time Updates**: Delivery personnel see live earnings updates

### SuperAdmin Financial Controls

#### **Fee Configuration**
SuperAdmins can adjust these percentages through the settings API:
- `deliveryFeePercentage`: % of delivery fees for delivery personnel (default: 60%)
- `serviceFeePercentage`: % of service fees for delivery personnel (default: 60%)
- `mobileMoneyFeeSharePercentage`: % of MM fees for delivery personnel (default: 60%)
- `defaultDeliveryFee`: Fallback delivery fee if not specified (default: GHS 5.00)
- `defaultServiceFeePercent`: % of order total as service fee if not specified (default: 0%)

#### **Payout Management**
- **View All Payouts**: See weekly earnings for all delivery personnel
- **Toggle Paid Status**: Mark individual payouts as paid/unpaid
- **Real-time Analytics**: Live dashboard with accurate financial data
- **Transparency**: Complete breakdown of earnings by source

### Example Earnings Calculation

**Scenario**: A delivery personnel completes:
- 5 regular orders with GHS 5.00 delivery fee each
- 3 static orders (GHS 5.00 default fee each)
- 2 mobile money transactions (GHS 10.00 fee each)

**Calculation**:
- Regular orders: (5 × GHS 5.00) × 60% = GHS 15.00
- Static orders: (3 × GHS 5.00) × 60% = GHS 9.00
- Mobile money: (2 × GHS 10.00) × 60% = GHS 12.00
- **Total Weekly Earnings**: GHS 36.00

## 📚 API Documentation

### Authentication
All protected routes require a Bearer token in the Authorization header:
```
Authorization: Bearer <jwt-token>
```

### Response Format
```json
{
  "success": true,
  "data": { ... },
  "message": "Success message"
}
```

### Error Format
```json
{
  "success": false,
  "message": "Error message",
  "details": { ... }
}
```

## 🔮 Future Features

### 🎯 High Priority
- **Payment Integration**: Stripe/Paystack integration for secure payments
- **Real-time Tracking**: WebSocket-based live order tracking
- **SMS Notifications**: Twilio integration for SMS alerts
- **Order Analytics**: Dashboard with sales analytics and insights
- **Inventory Management**: Stock tracking for restaurants
- **Multi-language Support**: Localization for different regions

### 🚀 Medium Priority
- **Advanced Search**: Elasticsearch integration for better search
- **Recommendation Engine**: ML-based item recommendations
- **Loyalty Program**: Points and rewards system
- **Bulk Order Management**: Support for large orders
- **API Rate Limiting**: Request throttling and rate limiting
- **Caching Layer**: Redis for improved performance

### 💡 Nice to Have
- **Microservices Architecture**: Break down into smaller services
- **GraphQL API**: Alternative to REST API
- **Webhook System**: Event-driven architecture
- **A/B Testing**: Feature flag system
- **Advanced Analytics**: Business intelligence dashboard
- **Mobile App API**: Dedicated endpoints for mobile apps

### 🔒 Security Enhancements
- **API Documentation**: Swagger/OpenAPI documentation
- **Input Sanitization**: Enhanced validation and sanitization
- **Rate Limiting**: Per-user and per-endpoint limits
- **Audit Logging**: Comprehensive activity logging
- **Data Encryption**: Field-level encryption for sensitive data
- **OAuth Integration**: Social login options

### 📊 Monitoring & DevOps
- **Health Checks**: System health monitoring
- **Logging**: Structured logging with Winston
- **Metrics**: Performance monitoring with Prometheus
- **Error Tracking**: Sentry integration
- **CI/CD Pipeline**: Automated testing and deployment
- **Docker Support**: Containerization

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the ISC License - see the [LICENSE](LICENSE) file for details.

## 👨‍💻 Author

**Joseph Cecil Odoi**
- Email: [your-email@example.com]
- GitHub: [@yourusername]

---

*Built with ❤️ for the Ghanaian delivery ecosystem*
