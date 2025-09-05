import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from '../models/user';
import Restaurant from '../models/restaurant';

const MONGODB_URI = 'mongodb+srv://josephgodwins015:5gyapaoUL3BJicG3@cluster0.oy8vd.mongodb.net/production?retryWrites=true&w=majority';

async function seedData() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('Connected to MongoDB');

    // Clear existing data
    await User.deleteMany({});
    await Restaurant.deleteMany({});

    // Create test users
    const hashedPassword = await bcrypt.hash('password123', 10);

    const users = [
      {
        email: 'superadmin@palastown.com',
        passwordHash: hashedPassword,
        name: 'Super Admin',
        role: 'superadmin',
        phoneNumber: '1234567890',
        areaName: 'Central Area',
        streetName: 'Main Street',
        houseNumber: '123'
      },
      {
        email: 'delivery@palastown.com',
        passwordHash: hashedPassword,
        name: 'Delivery Person',
        role: 'delivery',
        phoneNumber: '1234567891',
        areaName: 'Central Area',
        streetName: 'Main Street',
        houseNumber: '124'
      },
      {
        email: 'shopowner@palastown.com',
        passwordHash: hashedPassword,
        name: 'Shop Owner',
        role: 'shop_owner',
        phoneNumber: '1234567892',
        areaName: 'Central Area',
        streetName: 'Main Street',
        houseNumber: '125'
      },
      {
        email: 'customer@palastown.com',
        passwordHash: hashedPassword,
        name: 'Test Customer',
        role: 'customer',
        phoneNumber: '1234567893',
        areaName: 'Central Area',
        streetName: 'Main Street',
        houseNumber: '126'
      }
    ];

    await User.insertMany(users);
    console.log('Test users created');

    // Create sample restaurants
    const restaurants = [
      {
        restaurantName: 'Pizza Palace',
        areaName: 'Central Area',
        location: 'Central Area, Main Street',
        cuisines: ['Italian', 'Pizza'],
        menuItems: [
          {
            name: 'Margherita Pizza',
            price: 12.99
          },
          {
            name: 'Pepperoni Pizza',
            price: 14.99
          }
        ],
        imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=500',
        lastUpdated: new Date(),
        estimateDeliveryTime: 30
      },
      {
        restaurantName: 'Burger House',
        areaName: 'Central Area',
        location: 'Central Area, Main Street',
        cuisines: ['American', 'Burgers'],
        menuItems: [
          {
            name: 'Classic Burger',
            price: 8.99
          },
          {
            name: 'Cheese Burger',
            price: 9.99
          }
        ],
        imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=500',
        lastUpdated: new Date(),
        estimateDeliveryTime: 25
      },
      {
        restaurantName: 'Sushi Express',
        areaName: 'Downtown',
        location: 'Downtown, Market Street',
        cuisines: ['Japanese', 'Sushi'],
        menuItems: [
          {
            name: 'California Roll',
            price: 6.99
          },
          {
            name: 'Salmon Nigiri',
            price: 4.99
          }
        ],
        imageUrl: 'https://images.unsplash.com/photo-1579584425555-c3ce17fd4351?w=500',
        lastUpdated: new Date(),
        estimateDeliveryTime: 35
      },
      {
        restaurantName: 'Taco Fiesta',
        areaName: 'Downtown',
        location: 'Downtown, Market Street',
        cuisines: ['Mexican', 'Tacos'],
        menuItems: [
          {
            name: 'Beef Taco',
            price: 3.99
          },
          {
            name: 'Chicken Taco',
            price: 3.99
          }
        ],
        imageUrl: 'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?w=500',
        lastUpdated: new Date(),
        estimateDeliveryTime: 20
      },
      {
        restaurantName: 'Curry Corner',
        areaName: 'West Side',
        location: 'West Side, Oak Street',
        cuisines: ['Indian', 'Curry'],
        menuItems: [
          {
            name: 'Butter Chicken',
            price: 11.99
          },
          {
            name: 'Biryani',
            price: 13.99
          }
        ],
        imageUrl: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=500',
        lastUpdated: new Date(),
        estimateDeliveryTime: 40
      }
    ];

    await Restaurant.insertMany(restaurants);
    console.log('Sample restaurants created');

    console.log('Database seeded successfully!');
    console.log('\nTest Users:');
    console.log('Super Admin: superadmin@palastown.com / password123');
    console.log('Delivery: delivery@palastown.com / password123');
    console.log('Shop Owner: shopowner@palastown.com / password123');
    console.log('Customer: customer@palastown.com / password123');

  } catch (error) {
    console.error('Error seeding data:', error);
  } finally {
    await mongoose.disconnect();
  }
}

seedData();
