const axios = require('axios');
const cheerio = require('cheerio');

const scrapeUrl = async (url) => {
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      },
      timeout: 10000
    });
    
    const $ = cheerio.load(data);
    
    // Remove unwanted elements
    $('script, style, nav, footer, header, aside, noscript, iframe').remove();
    
    // Extract text from body or article
    let text = $('article').text() || $('body').text();
    
    // Clean up whitespace
    text = text.replace(/\s+/g, ' ').trim();
    
    return { url, text, success: true };
  } catch (error) {
    console.error(`Error scraping ${url}:`, error.message);
    return { url, text: null, success: false, error: error.message };
  }
};

module.exports = { scrapeUrl };
