import React, { useState, useEffect, useCallback, useMemo } from "react";
import { 
  Plus, 
  Search, 
  Clock, 
  Star, 
  Briefcase, 
  BookOpen, 
  Zap, 
  Trash2, 
  ChevronRight,
  Layout as LayoutIcon,
  Sun,
  Moon,
  Coffee,
  Calendar,
  Bold,
  Italic,
  List,
  ListOrdered,
  Code,
  Quote,
  Heading1,
  Heading2,
  Sparkles,
  X,
  CheckCircle2,
  ArrowLeft
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { format } from "date-fns";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { GoogleGenAI } from "@google/genai";
import { Routes, Route, useNavigate, useParams, Link, useLocation } from "react-router-dom";

// TipTap Imports
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { all, createLowlight } from "lowlight";

const lowlight = createLowlight(all);

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Note {
  _id: string;
  title: string;
  content: string;
  tags: string[];
  category: string;
  folder: string;
  updatedAt: string;
}

interface Folder {
  name: string;
  noteCount: number;
  totalFrequency: number;
  maxRecency: number;
  score: number;
  lastUpdated: string;
}

interface SidebarData {
  frequent: Note[];
  contextPinned: Note[];
  byCategory: {
    name: string;
    notes: Note[];
  }[];
  smartFavorites: {
    workMode: Note[];
    studyMode: Note[];
    recentlyActive: Note[];
  };
  currentHour: number;
}

interface Nudge {
  id: string;
  text: string;
  type: "temporal" | "content" | "habit";
}

// --- Components ---

function SidebarItem({ 
  note, 
  active, 
  onClick, 
  compact = false 
}: { 
  note: Note; 
  active: boolean; 
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "w-full text-left rounded-xl transition-all group flex items-center gap-3",
        compact ? "px-2 py-1" : "px-3 py-2.5",
        active ? "bg-zinc-900 text-white shadow-lg shadow-zinc-200" : "hover:bg-zinc-100/80 text-zinc-600"
      )}
    >
      <ChevronRight className={cn(
        "w-3.5 h-3.5 transition-transform",
        active ? "text-white" : "text-zinc-300 group-hover:text-zinc-500",
        active && "rotate-90"
      )} />
      <span className={cn(
        "truncate flex-1",
        compact ? "text-xs font-medium" : "text-sm font-medium"
      )}>
        {note.title || "Untitled"}
      </span>
      {note.category !== "none" && !active && (
        <div className={cn(
          "w-1.5 h-1.5 rounded-full",
          note.category === "work" ? "bg-blue-400" : 
          note.category === "study" ? "bg-emerald-400" : 
          note.category === "personal" ? "bg-amber-400" : "bg-zinc-300"
        )} />
      )}
    </button>
  );
}

function ToolbarButton({ 
  onClick, 
  active, 
  icon 
}: { 
  onClick: () => void; 
  active?: boolean; 
  icon: React.ReactNode;
}) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "p-2 rounded-lg transition-colors",
        active ? "bg-zinc-900 text-white" : "hover:bg-zinc-100 text-zinc-500"
      )}
    >
      {icon}
    </button>
  );
}

// --- Main App ---

export default function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [sidebarData, setSidebarData] = useState<SidebarData | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [nudges, setNudges] = useState<Nudge[]>([]);
  const [isGeneratingNudges, setIsGeneratingNudges] = useState(false);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [categories, setCategories] = useState<string[]>(["none", "work", "study", "personal"]);
  
  const isGeneratingRef = React.useRef(false);
  const hasAttemptedRef = React.useRef(false);
  const navigate = useNavigate();
  const location = useLocation();

  const ai = useMemo(() => new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" }), []);

  const fetchNotes = useCallback(async () => {
    try {
      const res = await fetch("/api/notes");
      if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) {
        throw new Error("Invalid response from server");
      }
      const data = await res.json();
      setNotes(data);
    } catch (err) {
      console.error("Fetch notes error:", err);
    }
  }, []);

  const fetchSidebar = useCallback(async () => {
    try {
      const res = await fetch("/api/sidebar");
      if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) {
        throw new Error("Invalid response from server");
      }
      const data = await res.json();
      setSidebarData(data);
    } catch (err) {
      console.error("Fetch sidebar error:", err);
    }
  }, []);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await fetch("/api/categories");
      const data = await res.json();
      setCategories(data);
    } catch (err) {
      console.error("Fetch categories error:", err);
    }
  }, []);

  const generateLocalNudges = useCallback((summary: any): Nudge[] => {
    const localNudges: string[] = [];
    const hour = new Date().getHours();
    
    if (hour >= 21 || hour <= 4) {
      localNudges.push("It's late. Maybe a quick evening review?");
    } else if (hour >= 8 && hour <= 10) {
      localNudges.push("Good morning. Ready to plan your day?");
    }

    const workNotes = summary.notes.filter((n: any) => n.category === "work");
    if (workNotes.length > 0) {
      const mostUsed = workNotes.sort((a: any, b: any) => b.openCount - a.openCount)[0];
      localNudges.push(`You've been focusing on "${mostUsed.title}" lately.`);
    }

    return localNudges.slice(0, 2).map((text, i) => ({
      id: `local-nudge-${Date.now()}-${i}`,
      text,
      type: "habit"
    }));
  }, []);

  const generateNudges = useCallback(async () => {
    if (isGeneratingRef.current || hasAttemptedRef.current) return;
    isGeneratingRef.current = true;
    setIsGeneratingNudges(true);
    hasAttemptedRef.current = true;
    
    let summaryData: any = null;
    try {
      const res = await fetch("/api/activity-summary");
      summaryData = await res.json();
      
      const prompt = `Based on the following user activity data from a note-taking app, generate 1-2 subtle, helpful "nudges" or insights. 
      The nudges should be short (max 10 words), encouraging, and respect cognitive load (no exclamation marks, very calm tone).
      
      Data:
      Current Time: ${new Date().toLocaleTimeString()}
      Notes: ${JSON.stringify(summaryData.notes.map((n: any) => ({ title: n.title, category: n.category, openCount: n.openCount })))}
      Recent Activity: ${JSON.stringify(summaryData.logs.slice(0, 10))}
      
      Return the nudges as a JSON array of strings. Only return the JSON.`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: { responseMimeType: "application/json" }
      });

      console.log("AI response:", response);

      const generatedNudges = JSON.parse(response.text || "[]");
      setNudges(generatedNudges.map((text: string, i: number) => ({
        id: `nudge-${Date.now()}-${i}`,
        text,
        type: "habit"
      })));
    } catch (err: any) {
      console.error("Failed to generate AI nudges, falling back to local logic:", err);
      if (summaryData) {
        setNudges(generateLocalNudges(summaryData));
      }
    } finally {
      isGeneratingRef.current = false;
      setIsGeneratingNudges(false);
    }
  }, [ai, generateLocalNudges]);

  useEffect(() => {
    const init = async () => {
      await Promise.all([fetchNotes(), fetchSidebar(), fetchCategories()]);
      setLoading(false);
      setTimeout(generateNudges, 2000);
    };
    init();
  }, [fetchNotes, fetchSidebar, fetchCategories, generateNudges]);

  const createNote = async (title: string = "New Note", content: string = "", category: string = "none", folder: string = "General") => {
    const res = await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, content, category, folder })
    });
    const newNote = await res.json();
    setNotes([newNote, ...notes]);
    fetchSidebar();
    fetchCategories();
    setConfirmation("Note created successfully!");
    setTimeout(() => setConfirmation(null), 3000);
    return newNote;
  };

  const updateNote = async (id: string, updates: Partial<Note>) => {
    const res = await fetch(`/api/notes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates)
    });
    const updated = await res.json();
    setNotes(prev => prev.map(n => n._id === id ? updated : n));
    fetchSidebar();
    fetchCategories();
    return updated;
  };

  const deleteNote = async (id: string) => {
    await fetch(`/api/notes/${id}`, { method: "DELETE" });
    setNotes(notes.filter(n => n._id !== id));
    fetchSidebar();
    fetchCategories();
    navigate("/");
  };

  const getTimeContextIcon = (hour: number) => {
    if (hour >= 5 && hour < 12) return <Sun className="w-4 h-4 text-amber-500" />;
    if (hour >= 12 && hour < 18) return <Coffee className="w-4 h-4 text-orange-500" />;
    return <Moon className="w-4 h-4 text-indigo-400" />;
  };

  const getTimeContextLabel = (hour: number) => {
    if (hour >= 5 && hour < 12) return "Morning Focus";
    if (hour >= 12 && hour < 18) return "Afternoon Deep Work";
    return "Evening Review";
  };

  if (loading) return (
    <div className="h-screen w-screen flex items-center justify-center bg-[#FDFCFB]">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
        className="w-8 h-8 border-2 border-zinc-200 border-t-zinc-800 rounded-full"
      />
    </div>
  );

  return (
    <div className="flex h-screen bg-[#FDFCFB] text-zinc-900 font-sans selection:bg-zinc-200">
      {/* Sidebar */}
      <aside className="w-72 border-r border-zinc-100 flex flex-col bg-white/50 backdrop-blur-xl">
        <div className="p-6 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 group">
            <div className="w-8 h-8 bg-zinc-900 rounded-lg flex items-center justify-center group-hover:scale-110 transition-transform">
              <Zap className="w-4 h-4 text-white fill-white" />
            </div>
            <span className="font-semibold tracking-tight">SmartNotes</span>
          </Link>
          <Link 
            to="/new"
            className="p-2 hover:bg-zinc-100 rounded-full transition-colors"
          >
            <Plus className="w-5 h-5" />
          </Link>
        </div>

        <div className="px-4 mb-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input 
              type="text"
              placeholder="Search notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-zinc-100/50 border-transparent focus:bg-white focus:border-zinc-200 border rounded-xl text-sm transition-all outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 space-y-6 pb-8">
          {/* All Notes */}
          <section>
            <div className="flex items-center gap-2 px-2 mb-2">
              <LayoutIcon className="w-4 h-4 text-zinc-400" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">All Documents</span>
            </div>
            <div className="space-y-0.5">
              {notes
                .filter(n => n.title.toLowerCase().includes(searchQuery.toLowerCase()))
                .map(note => (
                <SidebarItem 
                  key={note._id} 
                  note={note} 
                  active={location.pathname === `/note/${note._id}`}
                  onClick={() => navigate(`/note/${note._id}`)}
                />
              ))}
            </div>
          </section>

          {/* AI Nudges Section */}
          <AnimatePresence>
            {nudges.length > 0 && (
              <motion.section 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="px-2"
              >
                <div className="bg-indigo-50/50 border border-indigo-100/50 rounded-2xl p-4 relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button 
                      onClick={() => setNudges([])}
                      className="text-indigo-300 hover:text-indigo-500"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-500">Smart Insight</span>
                  </div>
                  <div className="space-y-3">
                    {nudges.map(nudge => (
                      <p key={nudge.id} className="text-xs text-indigo-900/70 leading-relaxed font-medium">
                        {nudge.text}
                      </p>
                    ))}
                  </div>
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* Context-Aware Section (Temporal HCI) */}
          {sidebarData?.contextPinned && sidebarData.contextPinned.length > 0 && (
            <section>
              <div className="flex items-center justify-between px-2 mb-2">
                <div className="flex items-center gap-2">
                  {getTimeContextIcon(sidebarData?.currentHour || 0)}
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    {getTimeContextLabel(sidebarData?.currentHour || 0)}
                  </span>
                </div>
              </div>
              <div className="space-y-0.5">
                {sidebarData?.contextPinned.map(note => (
                  <SidebarItem 
                    key={note._id} 
                    note={note} 
                    active={location.pathname === `/note/${note._id}`}
                    onClick={() => navigate(`/note/${note._id}`)}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Frequently Opened */}
          <section>
            <div className="flex items-center gap-2 px-2 mb-2">
              <Zap className="w-4 h-4 text-zinc-400" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Frequently Opened</span>
            </div>
            <div className="space-y-0.5">
              {sidebarData?.frequent.map(note => (
                <SidebarItem 
                  key={note._id} 
                  note={note} 
                  active={location.pathname === `/note/${note._id}`}
                  onClick={() => navigate(`/note/${note._id}`)}
                />
              ))}
            </div>
          </section>

          {/* Notes per Category */}
          {sidebarData?.byCategory && sidebarData.byCategory.length > 0 && (
            <section className="space-y-4">
              <div className="px-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Categories</span>
              </div>
              {sidebarData.byCategory.map(cat => (
                <div key={cat.name} className="space-y-1">
                  <div className="flex items-center gap-2 px-2 text-zinc-500">
                    <div className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      cat.name === "work" ? "bg-blue-400" : 
                      cat.name === "study" ? "bg-emerald-400" : 
                      cat.name === "personal" ? "bg-amber-400" : "bg-zinc-300"
                    )} />
                    <span className="text-xs font-bold uppercase tracking-tight opacity-70">{cat.name === "none" ? "Uncategorized" : cat.name}</span>
                  </div>
                  {cat.notes.map(note => (
                    <SidebarItem 
                      key={note._id} 
                      note={note} 
                      active={location.pathname === `/note/${note._id}`}
                      onClick={() => navigate(`/note/${note._id}`)}
                      compact
                    />
                  ))}
                </div>
              ))}
            </section>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col bg-white relative">
        {/* Confirmation Toast */}
        <AnimatePresence>
          {confirmation && (
            <motion.div 
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-zinc-900 text-white px-4 py-2 rounded-full shadow-2xl flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span className="text-sm font-medium">{confirmation}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <Routes>
          <Route path="/" element={<HomePage notes={notes} onCreate={createNote} />} />
          <Route path="/new" element={<NoteEditorPage onCreate={createNote} onUpdate={updateNote} onDelete={deleteNote} categories={categories} setConfirmation={setConfirmation} isNew />} />
          <Route path="/note/:id" element={<NoteEditorPage onCreate={createNote} onUpdate={updateNote} onDelete={deleteNote} categories={categories} setConfirmation={setConfirmation} />} />
        </Routes>
      </main>
    </div>
  );
}

// --- Page Components ---

function HomePage({ notes: initialNotes, onCreate }: { notes: Note[], onCreate: (t: string, c: string, cat: string, folder: string) => Promise<Note> }) {
  const navigate = useNavigate();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [scoredNotes, setScoredNotes] = useState<(Note & { score: number })[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(true);

  useEffect(() => {
    fetch("/api/folders")
      .then(res => res.json())
      .then(data => {
        setFolders(data);
        setLoadingFolders(false);
      })
      .catch(() => setLoadingFolders(false));
  }, []);

  useEffect(() => {
    fetch("/api/notes/scored")
      .then(res => res.json())
      .then(data => {
        setScoredNotes(data);
        setLoadingNotes(false);
      })
      .catch(() => setLoadingNotes(false));
  }, []);
  
  return (
    <div className="flex-1 overflow-y-auto p-12 mx-auto w-full">
      <header className="mb-12">
        <h1 className="text-4xl font-bold tracking-tight mb-4">Welcome back</h1>
        <p className="text-zinc-500">You have {initialNotes.length} notes stored in your workspace.</p>
      </header>

      {/* Folders Section */}
      <section className="mb-16">
        <div className="flex items-center gap-2 mb-6">
          <LayoutIcon className="w-5 h-5 text-zinc-400" />
          <h2 className="text-xl font-bold tracking-tight">Your Folders</h2>
          <span className="text-xs font-medium text-zinc-400 ml-2 uppercase tracking-widest">Ranked by relevance</span>
        </div>
        
        {loadingFolders ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-32 bg-zinc-50 rounded-3xl animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {folders.map(folder => (
              <div 
                key={folder.name}
                className="group p-6 bg-white border border-zinc-100 rounded-3xl shadow-sm hover:shadow-md hover:border-zinc-200 transition-all cursor-pointer flex flex-col relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 w-24 h-24 bg-zinc-50 rounded-full -mr-12 -mt-12 group-hover:scale-110 transition-transform" />
                <div className="flex items-center justify-between mb-4 relative">
                  <div className="w-10 h-10 bg-zinc-900 rounded-xl flex items-center justify-center">
                    <BookOpen className="w-5 h-5 text-white" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                    {folder.noteCount} {folder.noteCount === 1 ? 'Note' : 'Notes'}
                  </span>
                </div>
                <h3 className="font-bold text-lg mb-1 relative">{folder.name}</h3>
                <div className="mt-auto flex items-center gap-2 text-zinc-400 relative">
                  <Clock className="w-3 h-3" />
                  <span className="text-[10px] font-medium uppercase tracking-wider">Updated {format(new Date(folder.lastUpdated), "MMM d")}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex items-center gap-2 mb-6">
        <Clock className="w-5 h-5 text-zinc-400" />
        <h2 className="text-xl font-bold tracking-tight">Smart Activity Feed</h2>
        <span className="text-xs font-medium text-zinc-400 ml-2 uppercase tracking-widest">Resized by relevance</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 auto-rows-[180px]">
        {/* Create Card */}
        <button 
          onClick={() => navigate("/new")}
          className="md:col-span-1 md:row-span-1 border-2 border-dashed border-zinc-100 rounded-3xl flex flex-col items-center justify-center gap-3 hover:border-zinc-300 hover:bg-zinc-50 transition-all group"
        >
          <div className="w-12 h-12 bg-zinc-100 rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
            <Plus className="w-6 h-6 text-zinc-400" />
          </div>
          <span className="text-sm font-semibold text-zinc-500">Create New Note</span>
        </button>

        {loadingNotes ? (
          [1, 2, 3, 4, 5].map(i => (
            <div key={i} className="bg-zinc-50 rounded-3xl animate-pulse" />
          ))
        ) : (
          scoredNotes.slice(0, 10).map((note, index) => {
            // Determine size based on rank (0-indexed)
            let sizeClasses = "col-span-1 row-span-1";
            if (index === 0) sizeClasses = "md:col-span-2 md:row-span-2";
            else if (index === 1 || index === 2) sizeClasses = "md:col-span-1 md:row-span-2";
            
            return (
              <div 
                key={note._id}
                onClick={() => navigate(`/note/${note._id}`)}
                className={cn(
                  "p-8 bg-white border border-zinc-100 rounded-3xl shadow-sm hover:shadow-md hover:border-zinc-200 transition-all cursor-pointer flex flex-col group relative overflow-hidden",
                  sizeClasses
                )}
              >
                {/* Visual indicator for high score */}
                {index === 0 && (
                  <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-zinc-900 via-zinc-400 to-zinc-900" />
                )}
                
                <div className="flex items-center justify-between mb-4">
                  <div className={cn(
                    "w-2 h-2 rounded-full",
                    note.category === "work" ? "bg-blue-400" : 
                    note.category === "study" ? "bg-emerald-400" : 
                    note.category === "personal" ? "bg-amber-400" : "bg-zinc-200"
                  )} />
                  <div className="flex flex-col items-end">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                      {format(new Date(note.updatedAt), "MMM d")}
                    </span>
                    <span className="text-[8px] font-bold uppercase tracking-tighter text-zinc-300">
                      {note.folder}
                    </span>
                  </div>
                </div>
                
                <h3 className={cn(
                  "font-bold tracking-tight mb-2 line-clamp-3",
                  index === 0 ? "text-3xl" : "text-lg"
                )}>
                  {note.title || "Untitled"}
                </h3>
                
                {index === 0 && (
                  <p className="text-zinc-400 text-sm line-clamp-4 mb-4">
                    {note.content.replace(/<[^>]*>/g, '').slice(0, 200)}...
                  </p>
                )}

                <div className="mt-auto flex items-center justify-between">
                  <div className="flex items-center gap-2 text-zinc-400">
                    <Clock className="w-3 h-3" />
                    <span className="text-[10px] font-medium uppercase tracking-wider">
                      {index === 0 ? `Highly Relevant • ` : ""}
                      Edited {format(new Date(note.updatedAt), "h:mm a")}
                    </span>
                  </div>
                  {index < 3 && (
                    <Zap className={cn(
                      "w-4 h-4",
                      index === 0 ? "text-amber-400 fill-amber-400" : "text-zinc-200"
                    )} />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {initialNotes.length > 10 && (
        <div className="mt-12 text-center">
          <p className="text-sm text-zinc-400">Scroll the sidebar to see all your documents</p>
        </div>
      )}
    </div>
  );
}

function NoteEditorPage({ 
  onCreate, 
  onUpdate, 
  onDelete, 
  categories,
  setConfirmation,
  isNew = false 
}: { 
  onCreate: (t: string, c: string, cat: string, folder: string) => Promise<Note>, 
  onUpdate: (id: string, updates: Partial<Note>) => Promise<Note>,
  onDelete: (id: string) => Promise<void>,
  categories: string[],
  setConfirmation: (msg: string | null) => void,
  isNew?: boolean 
}) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [note, setNote] = useState<Note | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("none");
  const [folder, setFolder] = useState("General");
  const [showCustomCat, setShowCustomCat] = useState(false);
  const [customCat, setCustomCat] = useState("");
  const [allFolders, setAllFolders] = useState<string[]>(["General"]);
  const [showCustomFolder, setShowCustomFolder] = useState(false);
  const [customFolder, setCustomFolder] = useState("");

  const editor = useEditor({
    extensions: [
      StarterKit,
      CodeBlockLowlight.configure({ lowlight }),
    ],
    content: "",
  });

  useEffect(() => {
    fetch("/api/folders")
      .then(res => res.json())
      .then(data => setAllFolders(data.map((f: any) => f.name)));
  }, []);

  useEffect(() => {
    if (isNew) {
      setNote({ _id: "new", title: "", content: "", category: "none", folder: "General", updatedAt: new Date().toISOString(), tags: [] });
      setTitle("");
      setCategory("none");
      setFolder("General");
      editor?.commands.setContent("");
      setLoading(false);
    } else if (id) {
      setLoading(true);
      fetch(`/api/notes/${id}`)
        .then(res => res.json())
        .then(data => {
          setNote(data);
          setTitle(data.title);
          setCategory(data.category);
          setFolder(data.folder || "General");
          editor?.commands.setContent(data.content || "");
          setLoading(false);
        });
    }
  }, [id, isNew, editor]);

  const handleSaveNew = async () => {
    const content = editor?.getHTML() || "";
    const finalCat = showCustomCat ? customCat : category;
    const finalFolder = showCustomFolder ? customFolder : folder;
    const newNote = await onCreate(title || "Untitled", content, finalCat, finalFolder);
    navigate(`/note/${newNote._id}`);
  };

  const handleSaveExisting = async () => {
    if (!id) return;
    const content = editor?.getHTML() || "";
    const finalCat = showCustomCat ? customCat : category;
    const finalFolder = showCustomFolder ? customFolder : folder;
    await onUpdate(id, { title, content, category: finalCat, folder: finalFolder });
    setConfirmation("Note saved successfully!");
    setTimeout(() => setConfirmation(null), 3000);
  };

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setTitle(e.target.value);
  };

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newCat = e.target.value;
    if (newCat === "custom") {
      setShowCustomCat(true);
    } else {
      setShowCustomCat(false);
      setCategory(newCat);
    }
  };

  if (loading) return (
    <div className="flex-1 flex items-center justify-center">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
        className="w-6 h-6 border-2 border-zinc-200 border-t-zinc-800 rounded-full"
      />
    </div>
  );

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex-1 flex flex-col"
    >
      {/* Toolbar */}
      <header className="h-16 px-8 flex items-center justify-between border-b border-zinc-50">
        <div className="flex items-center gap-4">
          <button 
            onClick={() => navigate("/")}
            className="p-2 hover:bg-zinc-100 rounded-full transition-colors text-zinc-400"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 text-zinc-400 text-xs">
            <Clock className="w-3.5 h-3.5" />
            <span>{isNew ? "Drafting new note" : `Last edited ${note?.updatedAt ? format(new Date(note.updatedAt), "MMM d, h:mm a") : "Just now"}`}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* Folder Selection */}
          {showCustomFolder ? (
            <div className="flex items-center gap-2">
              <input 
                type="text"
                placeholder="New folder..."
                value={customFolder}
                onChange={(e) => setCustomFolder(e.target.value)}
                className="text-xs bg-zinc-100 border-none rounded-lg px-2 py-1 outline-none w-32"
              />
              <button 
                onClick={() => setShowCustomFolder(false)}
                className="text-[10px] text-zinc-400 hover:text-zinc-600 font-bold uppercase"
              >
                Cancel
              </button>
            </div>
          ) : (
            <select 
              value={folder}
              onChange={(e) => {
                if (e.target.value === "custom") setShowCustomFolder(true);
                else setFolder(e.target.value);
              }}
              className="text-xs bg-zinc-100 border-none rounded-lg px-2 py-1 outline-none"
            >
              {Array.from(new Set([...allFolders, "General"])).map(f => (
                <option key={f} value={f}>{f}</option>
              ))}
              <option value="custom">+ New Folder</option>
            </select>
          )}

          {showCustomCat ? (
            <div className="flex items-center gap-2">
              <input 
                type="text"
                placeholder="Custom category..."
                value={customCat}
                onChange={(e) => setCustomCat(e.target.value)}
                className="text-xs bg-zinc-100 border-none rounded-lg px-2 py-1 outline-none w-32"
              />
              <button 
                onClick={() => setShowCustomCat(false)}
                className="text-[10px] text-zinc-400 hover:text-zinc-600 font-bold uppercase"
              >
                Cancel
              </button>
            </div>
          ) : (
            <select 
              value={category}
              onChange={handleCategoryChange}
              className="text-xs bg-zinc-100 border-none rounded-lg px-2 py-1 outline-none"
            >
              {categories.map(cat => (
                <option key={cat} value={cat}>{cat === "none" ? "No Category" : cat.charAt(0).toUpperCase() + cat.slice(1)}</option>
              ))}
              <option value="custom">+ Add Custom</option>
            </select>
          )}
          
          {isNew ? (
            <button 
              onClick={handleSaveNew}
              className="bg-zinc-900 text-white text-xs font-bold px-4 py-1.5 rounded-lg hover:bg-zinc-800 transition-colors flex items-center gap-2"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Note
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button 
                onClick={handleSaveExisting}
                className="bg-zinc-900 text-white text-xs font-bold px-4 py-1.5 rounded-lg hover:bg-zinc-800 transition-colors"
              >
                Save
              </button>
              <button 
                onClick={() => id && onDelete(id)}
                className="p-2 hover:bg-red-50 text-zinc-400 hover:text-red-500 rounded-lg transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Editor Toolbar */}
      <div className="px-8 py-2 border-b border-zinc-50 flex items-center gap-1">
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleBold().run()}
          active={editor?.isActive("bold")}
          icon={<Bold className="w-4 h-4" />}
        />
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          active={editor?.isActive("italic")}
          icon={<Italic className="w-4 h-4" />}
        />
        <div className="w-px h-4 bg-zinc-100 mx-1" />
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
          active={editor?.isActive("heading", { level: 1 })}
          icon={<Heading1 className="w-4 h-4" />}
        />
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          active={editor?.isActive("heading", { level: 2 })}
          icon={<Heading2 className="w-4 h-4" />}
        />
        <div className="w-px h-4 bg-zinc-100 mx-1" />
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          active={editor?.isActive("bulletList")}
          icon={<List className="w-4 h-4" />}
        />
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          active={editor?.isActive("orderedList")}
          icon={<ListOrdered className="w-4 h-4" />}
        />
        <div className="w-px h-4 bg-zinc-100 mx-1" />
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          active={editor?.isActive("blockquote")}
          icon={<Quote className="w-4 h-4" />}
        />
        <ToolbarButton 
          onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
          active={editor?.isActive("codeBlock")}
          icon={<Code className="w-4 h-4" />}
        />
      </div>

      {/* Editor */}
      <div className="flex-1 overflow-y-auto p-12 max-w-4xl mx-auto w-full">
        <input 
          type="text"
          value={title}
          onChange={handleTitleChange}
          placeholder="Note Title"
          className="w-full text-5xl font-bold tracking-tight border-none outline-none placeholder:text-zinc-200 mb-8"
        />
        <EditorContent editor={editor} />
      </div>
    </motion.div>
  );
}
