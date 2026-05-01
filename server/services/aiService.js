const { ChatGroq } = require('@langchain/groq');
const { RecursiveCharacterTextSplitter } = require('@langchain/textsplitters');

const summarizeContent = async (text, url) => {
  try {
    if (!text || text.length < 50) return "Not enough content to summarize.";

    const llm = new ChatGroq({
      model: "llama-3.3-70b-versatile", // Fast and capable open source model on Groq
      temperature: 0,
      maxTokens: 1024,
    });

    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 4000,
      chunkOverlap: 200,
    });

    const chunks = await splitter.splitText(text);
    
    let combinedSummary = "";

    // Process each chunk
    for (let i = 0; i < chunks.length; i++) {
      const prompt = `
        Analyze the following text extracted from a webpage (${url}).
        Extract the core "signal" and meaningful updates, discarding any fluff, ads, or irrelevant boilerplate.
        Provide a concise summary of the key points.
        
        Text:
        ${chunks[i]}
      `;

      const response = await llm.invoke(prompt);
      combinedSummary += response.content + "\n\n";
    }

    // If there were multiple chunks, do a final reduction
    if (chunks.length > 1) {
      const finalPrompt = `
        Synthesize the following summaries into a single cohesive, well-formatted markdown brief.
        Highlight the main takeaways.
        
        Summaries:
        ${combinedSummary}
      `;
      const finalResponse = await llm.invoke(finalPrompt);
      return finalResponse.content;
    }

    return combinedSummary.trim();
  } catch (error) {
    console.error(`AI Summarization error for ${url}:`, error);
    return "Failed to generate summary due to an error.";
  }
};

module.exports = { summarizeContent };
