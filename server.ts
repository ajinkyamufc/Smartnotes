import express from "express";
import { createServer as createViteServer } from "vite";
import mongoose from "mongoose";
// @ts-ignore
import cors from "cors"; 
import dotenv from "dotenv";

dotenv.config();

// MongoDB Setup
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/smartnotes";

mongoose.connect(MONGODB_URI)
  .then(() => console.log("Connected to MongoDB"))
  .catch(err => console.error("MongoDB connection error:", err));

const noteSchema = new mongoose.Schema({
  title: { type: String, default: "Untitled" },
  content: { type: String, default: "" },
  category: { type: String, default: "none" },
  folder: { type: String, default: "General" },
  tags: { type: [String], default: [] },
  openCount: { type: Number, default: 0 },
  lastOpened: { type: Date, default: Date.now },
}, { timestamps: true });

const activityLogSchema = new mongoose.Schema({
  noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note' },
  type: { type: String },
  timestamp: { type: Date, default: Date.now }
});

const Note = mongoose.model("Note", noteSchema);
const ActivityLog = mongoose.model("ActivityLog", activityLogSchema);

// Seed data if empty
async function seedData() {
  const count = await Note.countDocuments();
  if (count === 0) {
    await Note.create([
      { title: "Daily Journal", content: "Morning reflections...", category: "personal", openCount: 15 },
      { title: "Project Roadmap", content: "Q1 goals...", category: "work", openCount: 25 },
      { title: "Meeting Notes: Design Sync", content: "UI updates...", category: "work", openCount: 10 },
      { title: "Learning React Hooks", content: "Notes on useEffect...", category: "study", openCount: 5 },
      { title: "Grocery List", content: "Milk, eggs...", category: "personal", openCount: 2 }
    ]);
    console.log("Database seeded");
  }
}
seedData();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  // API Routes with Error Handling
  app.get("/api/notes/scored", async (req, res) => {
    try {
      const notes = await Note.find();
      const now = new Date();
      const currentHour = now.getHours();

      const scoredNotes = notes.map(note => {
        const lastOpened = new Date(note.lastOpened);
        const hoursSinceLastOpen = (now.getTime() - lastOpened.getTime()) / (1000 * 60 * 60);
        
        const frequency = note.openCount || 0;
        const recency = 1 / (hoursSinceLastOpen + 1);
        const lambda = 0.05;
        const decayScore = frequency * Math.exp(-lambda * hoursSinceLastOpen);
        
        let contextBoost = 0;
        const category = note.category.toLowerCase();
        const title = note.title.toLowerCase();

        if (currentHour >= 8 && currentHour <= 11) {
          if (category === "personal" || title.includes("journal") || title.includes("daily")) contextBoost = 0.3;
        } else if (currentHour >= 9 && currentHour <= 18) {
          if (category === "work" || title.includes("meeting") || title.includes("project")) contextBoost = 0.3;
        } else if (currentHour >= 19 && currentHour <= 23) {
          if (category === "study" || category === "personal") contextBoost = 0.3;
        }

        const score = (decayScore * 0.5) + (recency * 5) + (contextBoost * 10);
        return { ...note.toObject(), score };
      });

      scoredNotes.sort((a, b) => b.score - a.score);
      res.json(scoredNotes);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch scored notes" });
    }
  });

  app.get("/api/notes", async (req, res) => {
    try {
      const notes = await Note.find().sort({ updatedAt: -1 });
      res.json(notes);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch notes" });
    }
  });

  app.post("/api/notes", async (req, res) => {
    try {
      const { title, content, category, folder } = req.body;
      const note = await Note.create({
        title: title || "Untitled",
        content: content || "",
        category: category || "none",
        folder: folder || "General"
      });
      res.json(note);
    } catch (err) {
      res.status(500).json({ error: "Failed to create note" });
    }
  });

  app.get("/api/notes/:id", async (req, res) => {
    try {
      const id = req.params.id;
      const note = await Note.findByIdAndUpdate(
        id,
        { $inc: { openCount: 1 }, lastOpened: new Date() },
        { new: true }
      );
      if (!note) return res.status(404).json({ error: "Note not found" });
      
      await ActivityLog.create({ noteId: id, type: 'open' });
      res.json(note);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch note" });
    }
  });

  app.patch("/api/notes/:id", async (req, res) => {
    try {
      const id = req.params.id;
      const { title, content, category, folder } = req.body;
      
      const updates: any = {};
      if (title !== undefined) updates.title = title;
      if (content !== undefined) {
        updates.content = content;
        await ActivityLog.create({ noteId: id, type: 'edit' });
      }
      if (category !== undefined) updates.category = category;
      if (folder !== undefined) updates.folder = folder;
      
      const note = await Note.findByIdAndUpdate(id, updates, { new: true });
      res.json(note);
    } catch (err) {
      res.status(500).json({ error: "Failed to update note" });
    }
  });

  app.delete("/api/notes/:id", async (req, res) => {
    try {
      await Note.findByIdAndDelete(req.params.id);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to delete note" });
    }
  });

  app.get("/api/activity-summary", async (req, res) => {
    try {
      const logs = await ActivityLog.find().sort({ timestamp: -1 }).limit(50);
      const notes = await Note.find({}, 'title category openCount updatedAt');
      res.json({ logs, notes });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch activity summary" });
    }
  });

  app.get("/api/categories", async (req, res) => {
    try {
      const categories = await Note.distinct("category");
      const defaults = ["none", "work", "study", "personal"];
      const allCategories = Array.from(new Set([...defaults, ...categories]));
      res.json(allCategories);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch categories" });
    }
  });

  app.get("/api/folders", async (req, res) => {
    try {
      const notes = await Note.find();
      const now = new Date();
      
      // Group notes by folder
      const folderGroups: Record<string, any[]> = {};
      notes.forEach(note => {
        const folder = note.folder || "General";
        if (!folderGroups[folder]) folderGroups[folder] = [];
        folderGroups[folder].push(note);
      });

      const folders = Object.entries(folderGroups).map(([name, folderNotes]) => {
        let totalFrequency = 0;
        let maxRecency = 0;
        let totalDecayScore = 0;
        const lambda = 0.05;

        folderNotes.forEach(note => {
          const lastOpened = new Date(note.lastOpened);
          const hoursSinceLastOpen = (now.getTime() - lastOpened.getTime()) / (1000 * 60 * 60);
          
          const frequency = note.openCount || 0;
          const recency = 1 / (hoursSinceLastOpen + 1);
          const decayScore = frequency * Math.exp(-lambda * hoursSinceLastOpen);

          totalFrequency += frequency;
          if (recency > maxRecency) maxRecency = recency;
          totalDecayScore += decayScore;
        });

        // Folder score is an aggregate of its notes
        const score = (totalDecayScore * 0.5) + (maxRecency * 5);

        return {
          name,
          noteCount: folderNotes.length,
          totalFrequency,
          maxRecency,
          score,
          lastUpdated: new Date(Math.max(...folderNotes.map(n => new Date(n.updatedAt).getTime())))
        };
      });

      // Sort by score descending
      folders.sort((a, b) => b.score - a.score);
      res.json(folders);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch folders" });
    }
  });

  app.get("/api/sidebar", async (req, res) => {
    try {
      const notes = await Note.find();
      const now = new Date();
      const currentHour = now.getHours();

      const scoredNotes = notes.map(note => {
        const lastOpened = new Date(note.lastOpened);
        const hoursSinceLastOpen = (now.getTime() - lastOpened.getTime()) / (1000 * 60 * 60);
        
        // 1. Frequency Score
        const frequency = note.openCount || 0;
        
        // 2. Recency Score
        const recency = 1 / (hoursSinceLastOpen + 1);
        
        // 3. Decay Function (Exponential Decay)
        // lambda = 0.05 means score halves roughly every 14 hours
        const lambda = 0.05;
        const decayScore = frequency * Math.exp(-lambda * hoursSinceLastOpen);
        
        // 4. Context Score (Time-of-day weighting)
        let contextBoost = 0;
        const category = note.category.toLowerCase();
        const title = note.title.toLowerCase();

        if (currentHour >= 8 && currentHour <= 11) {
          // Morning: Journaling/Personal
          if (category === "personal" || title.includes("journal") || title.includes("daily")) contextBoost = 0.3;
        } else if (currentHour >= 9 && currentHour <= 18) {
          // Working Hours: Work notes
          if (category === "work" || title.includes("meeting") || title.includes("project")) contextBoost = 0.3;
        } else if (currentHour >= 19 && currentHour <= 23) {
          // Evening: Study/Personal
          if (category === "study" || category === "personal") contextBoost = 0.3;
        }

        // Final Score Calculation
        // Combining decay (which includes frequency) with recency and context boost
        const finalScore = (decayScore * 0.5) + (recency * 5) + (contextBoost * 10);
        
        return { ...note.toObject(), score: finalScore };
      });

      const frequent = [...scoredNotes].sort((a, b) => b.score - a.score).slice(0, 5);

      let contextPinned: any[] = [];
      if (currentHour >= 8 && currentHour <= 11) {
        contextPinned = scoredNotes.filter(n => n.title.toLowerCase().includes("daily") || n.title.toLowerCase().includes("journal"));
      } else if (currentHour >= 9 && currentHour <= 18) {
        contextPinned = scoredNotes.filter(n => n.category === "work" || n.title.toLowerCase().includes("meeting"));
      }

      // Group by category
      const categories = Array.from(new Set(scoredNotes.map(n => n.category)));
      const byCategory = categories.map(cat => ({
        name: cat,
        notes: scoredNotes.filter(n => n.category === cat)
      }));

      res.json({
        frequent,
        contextPinned: contextPinned.slice(0, 3),
        byCategory,
        smartFavorites: {
          workMode: scoredNotes.filter(n => n.category === "work").slice(0, 3),
          studyMode: scoredNotes.filter(n => n.category === "study").slice(0, 3),
          recentlyActive: [...scoredNotes].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(0, 3)
        },
        currentHour
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch sidebar data" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
