
const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { searchSponsors } = require("./services/tavilyservice");
const { analyzeWithGemini } = require("./services/geminiservice");
const { discoverSponsors } = require("./agent/sponsorgraph");


const app = express();

console.log(
  "Tavily API key loaded:",
  Boolean(process.env.TAVILY_API_KEY)
);

// Middleware
app.use(cors());
app.use(express.json());

// Middleware
app.use(cors());
app.use(express.json());

// Test route
app.get("/", (req, res) => {
  res.send("SponsorScout AI Backend is running!");
});

// Health-check API
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "SponsorScout AI backend is working!"
  });
});
// Discover potential sponsors using the AI agent
app.post("/api/sponsors/discover", async (req, res) => {
  try {
    const {
      eventName,
      description,
      category,
      location,
      audienceSize,
      audienceType,
      sponsorshipNeeds,
      budget
    } = req.body;

    // Validate required event details
    if (
      !eventName ||
      !description ||
      !category ||
      !location ||
      !audienceSize ||
      !audienceType ||
      !Array.isArray(sponsorshipNeeds) ||
      sponsorshipNeeds.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required event details."
      });
    }

    const event = {
      eventName,
      description,
      category,
      location,
      audienceSize,
      audienceType,
      sponsorshipNeeds,
      budget: budget || "Not specified"
    };

    console.log("Starting sponsor discovery for:", eventName);

    // Run the LangGraph agent
    const sponsors = await discoverSponsors(event);

    res.status(200).json({
      success: true,
      message: "Sponsor discovery completed successfully!",
      sponsors
    });

  } catch (error) {
    console.error("Sponsor discovery failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to discover sponsors at the moment.",
      error: error.message
    });
  }
});
app.get("/api/test-search", async (req, res) => {
  try {
    const results = await searchSponsors(
      "Indian companies that sponsor college technology events"
    );

    res.json({
      success: true,
      results: results
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Tavily search failed",
      error: error.message
    });
  }
});
app.get("/api/test-gemini", async (req, res) => {
  try {
    const answer = await analyzeWithGemini(
      "In two simple sentences, explain why technology companies might sponsor college hackathons."
    );

    res.json({
      success: true,
      answer: answer
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Gemini test failed",
      error: error.message
    });
  }
});
// Test the complete SponsorScout AI agent
app.post("/api/test-agent", async (req, res) => {
  try {
    const event = req.body;

    console.log("Starting SponsorScout AI agent...");

    const sponsors = await discoverSponsors(event);

    res.json({
      success: true,
      message: "Sponsor discovery completed!",
      sponsors: sponsors
    });

  } catch (error) {
    console.error("Agent failed:", error.message);

    res.status(500).json({
      success: false,
      message: "Sponsor discovery failed.",
      error: error.message
    });
  }
});
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`SponsorScout AI backend running at http://localhost:${PORT}`);
});
