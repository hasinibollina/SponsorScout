
const { tavily } = require("@tavily/core");

const tavilyClient = tavily({
  apiKey: process.env.TAVILY_API_KEY
});

async function searchSponsors(searchQuery) {
  try {
    const response = await tavilyClient.search(searchQuery, {
      searchDepth: "basic",
      maxResults: 5
    });

    return response.results;
  } catch (error) {
    console.error("Tavily search failed:", error.message);
    throw error;
  }
}

module.exports = { searchSponsors };
