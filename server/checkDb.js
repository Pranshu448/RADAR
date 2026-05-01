require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');

const checkDb = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const users = await User.find({});
    console.log(`Total users in DB: ${users.length}`);
    for (const u of users) {
      console.log(`User ${u.email}: pendingLinks = ${JSON.stringify(u.pendingLinks)}`);
    }
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
};
checkDb();
