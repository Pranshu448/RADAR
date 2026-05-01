require('dotenv').config();
const { ChatGroq } = require('@langchain/groq');

async function test() {
  try {
    console.log("Testing Groq with API Key:", process.env.GROQ_API_KEY ? "Key exists" : "Key is missing");
    const llm = new ChatGroq({
      model: "llama-3.3-70b-versatile",
      apiKey: process.env.GROQ_API_KEY,
      maxTokens: 1024,
    });
    const response = await llm.invoke("Say hello");
    console.log("Success:", response.content);
  } catch (err) {
    console.error("Error details:", err);
  }
}
test();
