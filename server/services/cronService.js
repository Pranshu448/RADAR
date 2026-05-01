const cron = require('node-cron');
const User = require('../models/User');
const Brief = require('../models/Brief');
const { scrapeUrl } = require('./scraperService');
const { summarizeContent } = require('./aiService');
const { sendBriefNotification } = require('./emailService');

const generateBriefs = async () => {
  console.log('Starting daily brief generation...');
  try {
    const generatedBriefs = [];
    // Find users with pending links
    const users = await User.find({ pendingLinks: { $exists: true, $not: { $size: 0 } } });
    console.log(`Found ${users.length} users with pending links.`);

    for (const user of users) {
      console.log(`Processing briefs for user: ${user.email}`);
      
      let finalBriefContent = `# Daily Brief for ${new Date().toLocaleDateString()}\n\n`;
      const sourceLinks = [...user.pendingLinks];
      
      for (const link of sourceLinks) {
        console.log(`Scraping: ${link}`);
        const scrapeResult = await scrapeUrl(link);
        
        if (scrapeResult.success && scrapeResult.text) {
          console.log(`Summarizing: ${link}`);
          const summary = await summarizeContent(scrapeResult.text, link);
          finalBriefContent += `## [Source](${link})\n${summary}\n\n`;
        } else {
          finalBriefContent += `## [Source](${link})\n*Failed to scrape or extract content.*\n\n`;
        }
      }

      // Save to database
      const newBrief = new Brief({
        userId: user._id,
        content: finalBriefContent,
        sourceLinks: sourceLinks
      });
      await newBrief.save();
      console.log(`Saved brief for ${user.email}`);

      // Clear pending links
      user.pendingLinks = [];
      await user.save();

      // Send email notification
      await sendBriefNotification(user.email, newBrief._id);
      
      generatedBriefs.push(newBrief);
    }
    console.log('Daily brief generation completed.');
    return generatedBriefs;
  } catch (error) {
    console.error('Error in daily brief generation:', error);
    throw error;
  }
};

const startDailyCron = () => {
  // Run every day at 8:00 AM server time
  cron.schedule('0 8 * * *', () => {
    generateBriefs();
  });
  console.log('Daily cron job scheduled for 8:00 AM');
};

module.exports = { startDailyCron, generateBriefs };
