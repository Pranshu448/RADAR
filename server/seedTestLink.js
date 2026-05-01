require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');

const seedTestLink = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    
    // Find a user or create a fake one if none exists
    let user = await User.findOne();
    if (!user) {
      user = new User({
        googleId: 'test1234',
        email: 'test@example.com',
        name: 'Test User'
      });
      await user.save();
      console.log('Created test user.');
    }

    // Add a test link to their pendingLinks
    user.pendingLinks = ['https://www.geeksforgeeks.org/javascript/introduction-to-javascript/'];
    await user.save();
    
    console.log(`Added test link to user: ${user.email}`);
    process.exit(0);
  } catch (error) {
    console.error('Error seeding test link:', error);
    process.exit(1);
  }
};

seedTestLink();
