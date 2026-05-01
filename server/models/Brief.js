const mongoose = require("mongoose");

const briefSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  content: {
    type: String,
    required: true
  },
  date: {
    type: Date,
    default: Date.now
  },
  sourceLinks: [{
    type: String,
    trim: true
  }]
});

module.exports = mongoose.model("Brief", briefSchema);
