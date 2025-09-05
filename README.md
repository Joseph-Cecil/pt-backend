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
- Automatic delivery personnel assignment
- Order history and tracking

### 🚚 Delivery System
- Delivery personnel management
- Area-based assignment algorithm
- Order pickup and delivery tracking
- Delivery status updates

### 👥 User Management
- Multi-role user system:
  - **Customers**: Browse, order, track
  - **Shop Owners**: Manage restaurants and orders
  - **Delivery Personnel**: Manage assigned orders
  - **Super Admin**: System administration
- User profile management
- Area-based user organization

### 🔔 Push Notifications
- Web Push API integration
- Real-time order notifications
- Subscription management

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

### Delivery Routes (`/api/delivery`)
- `GET /my-orders` - Get assigned orders
- `PATCH /:orderId/assign` - Self-assign order
- `PATCH /:orderId/reassign` - Reassign order

### Admin Routes (`/api/admin`)
- `GET /users` - Get all users
- `GET /restaurants` - Get all restaurants
- `PATCH /users/:userId/role` - Update user role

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
