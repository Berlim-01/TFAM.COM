const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const Database = require("better-sqlite3");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.COOKIE_SECRET || (process.env.NODE_ENV === "production" ? "" : "tfam-local-development-secret");
if (!SECRET) throw new Error("Defina COOKIE_SECRET no ambiente de produção.");
const dbPath = process.env.DATABASE_PATH || path.join(__dirname, "data", "tfam.sqlite");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, display_name TEXT NOT NULL DEFAULT 'Visitante',
 bio TEXT NOT NULL DEFAULT '', xp INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS posts (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id),
 body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS likes (
 user_id TEXT NOT NULL REFERENCES users(id), post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id, post_id)
);
CREATE TABLE IF NOT EXISTS comments (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id),
 post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, body TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS games (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id),
 game TEXT NOT NULL, score INTEGER NOT NULL, xp_earned INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id, created_at);
`);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", "data:", "https:"], mediaSrc: ["'self'", "https:"],
  frameSrc: ["https://pluto.tv", "https://www.pluto.tv", "https://www.youtube-nocookie.com", "https://www.youtube.com", "https://open.spotify.com"],
  connectSrc: ["'self'", "https://api.jamendo.com"]
}}}));
app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());
app.use("/api", rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));

function sign(value) {
 const sig = crypto.createHmac("sha256", SECRET).update(value).digest("hex");
 return `${value}.${sig}`;
}
function valid(token) {
 if (!token || !token.includes(".")) return null;
 const i = token.lastIndexOf(".");
 const value = token.slice(0, i), sig = token.slice(i + 1);
 const expected = crypto.createHmac("sha256", SECRET).update(value).digest("hex");
 return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? value : null;
}
app.use((req, res, next) => {
 let id = valid(req.cookies.tfam_guest);
 if (!id) {
   id = crypto.randomUUID();
   res.cookie("tfam_guest", sign(id), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 1000*60*60*24*365 });
 }
 db.prepare("INSERT OR IGNORE INTO users(id) VALUES (?)").run(id);
 req.userId = id;
 next();
});
const fail = (res, code, message) => res.status(code).json({ error: message });
const clean = (s, max) => typeof s === "string" ? s.trim().slice(0, max) : "";
const userShape = u => ({ id:u.id, name:u.display_name, bio:u.bio, xp:u.xp, level:Math.floor(u.xp/100)+1 });
function getUser(id) { return db.prepare("SELECT * FROM users WHERE id=?").get(id); }

app.get("/api/health", (req,res)=>res.json({ok:true, service:"TFAM", database:"connected"}));
app.get("/api/me", (req,res)=>res.json(userShape(getUser(req.userId))));
app.patch("/api/me", (req,res)=>{
 const name=clean(req.body.name,24), bio=clean(req.body.bio,160);
 if(name.length<2) return fail(res,400,"Nome deve ter ao menos 2 caracteres.");
 db.prepare("UPDATE users SET display_name=?, bio=? WHERE id=?").run(name,bio,req.userId);
 res.json(userShape(getUser(req.userId)));
});
app.get("/api/users", (req,res)=>{
 const q=clean(req.query.q,40);
 const rows=q ? db.prepare("SELECT * FROM users WHERE display_name LIKE ? ORDER BY created_at DESC LIMIT 30").all(`%${q}%`)
 : db.prepare("SELECT * FROM users ORDER BY created_at DESC LIMIT 30").all();
 res.json(rows.map(userShape));
});
app.get("/api/users/:id", (req,res)=>{
 const u=getUser(req.params.id); if(!u) return fail(res,404,"Perfil não encontrado.");
 const posts=db.prepare(`SELECT p.*,u.display_name, (SELECT count(*) FROM likes l WHERE l.post_id=p.id) likes,
 (SELECT count(*) FROM comments c WHERE c.post_id=p.id) comments,
 EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=?) liked
 FROM posts p JOIN users u ON u.id=p.user_id WHERE p.user_id=? ORDER BY p.created_at DESC LIMIT 30`).all(req.userId,u.id);
 res.json({user:userShape(u),posts});
});
app.get("/api/posts",(req,res)=>{
 const q=clean(req.query.q,100);
 const rows=q ? db.prepare(`SELECT p.*,u.display_name,(SELECT count(*) FROM likes l WHERE l.post_id=p.id) likes,
 (SELECT count(*) FROM comments c WHERE c.post_id=p.id) comments,
 EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=?) liked
 FROM posts p JOIN users u ON u.id=p.user_id WHERE p.body LIKE ? ORDER BY p.created_at DESC LIMIT 60`).all(req.userId,`%${q}%`)
 : db.prepare(`SELECT p.*,u.display_name,(SELECT count(*) FROM likes l WHERE l.post_id=p.id) likes,
 (SELECT count(*) FROM comments c WHERE c.post_id=p.id) comments,
 EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=?) liked
 FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 60`).all(req.userId);
 res.json(rows);
});
app.post("/api/posts",(req,res)=>{
 const body=clean(req.body.body,1000); if(body.length<1) return fail(res,400,"Escreva algo antes de publicar.");
 const info=db.prepare("INSERT INTO posts(user_id,body) VALUES (?,?)").run(req.userId,body);
 res.status(201).json(db.prepare("SELECT p.*, (SELECT count(*) FROM likes WHERE post_id=p.id) likes, 0 comments, 0 liked, u.display_name FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=?").get(info.lastInsertRowid));
});
app.patch("/api/posts/:id",(req,res)=>{
 const body=clean(req.body.body,1000); if(!body) return fail(res,400,"Publicação vazia.");
 const r=db.prepare("UPDATE posts SET body=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").run(body,req.params.id,req.userId);
 if(!r.changes) return fail(res,404,"Publicação não encontrada ou não é sua.");
 res.json({ok:true});
});
app.delete("/api/posts/:id",(req,res)=>{
 const r=db.prepare("DELETE FROM posts WHERE id=? AND user_id=?").run(req.params.id,req.userId);
 if(!r.changes) return fail(res,404,"Publicação não encontrada ou não é sua.");
 res.json({ok:true});
});
app.post("/api/posts/:id/like",(req,res)=>{
 const id=Number(req.params.id); if(!db.prepare("SELECT id FROM posts WHERE id=?").get(id)) return fail(res,404,"Publicação não encontrada.");
 const exists=db.prepare("SELECT 1 FROM likes WHERE user_id=? AND post_id=?").get(req.userId,id);
 if(exists) db.prepare("DELETE FROM likes WHERE user_id=? AND post_id=?").run(req.userId,id);
 else db.prepare("INSERT INTO likes(user_id,post_id) VALUES (?,?)").run(req.userId,id);
 res.json({liked:!exists,likes:db.prepare("SELECT count(*) n FROM likes WHERE post_id=?").get(id).n});
});
app.get("/api/posts/:id/comments",(req,res)=>{
 res.json(db.prepare("SELECT c.id,c.body,c.created_at,u.display_name,u.id user_id FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? ORDER BY c.created_at ASC").all(req.params.id));
});
app.post("/api/posts/:id/comments",(req,res)=>{
 const body=clean(req.body.body,500); if(!body) return fail(res,400,"Comentário vazio.");
 if(!db.prepare("SELECT id FROM posts WHERE id=?").get(req.params.id)) return fail(res,404,"Publicação não encontrada.");
 const r=db.prepare("INSERT INTO comments(user_id,post_id,body) VALUES (?,?,?)").run(req.userId,req.params.id,body);
 res.status(201).json(db.prepare("SELECT c.*,u.display_name FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=?").get(r.lastInsertRowid));
});
app.post("/api/games/score",(req,res)=>{
 const game=clean(req.body.game,30), score=Math.floor(Number(req.body.score));
 if(!["reflexo","memoria","numero"].includes(game) || !Number.isFinite(score) || score<0 || score>100000) return fail(res,400,"Resultado inválido.");
 const xp=Math.max(1,Math.min(50,Math.floor(score/10)+5));
 db.prepare("INSERT INTO games(user_id,game,score,xp_earned) VALUES (?,?,?,?)").run(req.userId,game,score,xp);
 db.prepare("UPDATE users SET xp=xp+? WHERE id=?").run(xp,req.userId);
 res.status(201).json({score,xp,user:userShape(getUser(req.userId))});
});
app.get("/api/games/history",(req,res)=>res.json(db.prepare("SELECT game,score,xp_earned,created_at FROM games WHERE user_id=? ORDER BY created_at DESC LIMIT 20").all(req.userId)));
app.get("/api/music/search",async(req,res)=>{
 const q=clean(req.query.q,80); if(!q) return res.json([]);
 if(!process.env.JAMENDO_CLIENT_ID) return res.status(503).json({error:"Integração musical desativada. Configure JAMENDO_CLIENT_ID com uma chave autorizada do Jamendo."});
 try {
  const url=new URL("https://api.jamendo.com/v3.0/tracks/");
  url.search=new URLSearchParams({client_id:process.env.JAMENDO_CLIENT_ID,format:"json",limit:"15",search:q,audioformat:"mp31",include:"licenses"});
  const response=await fetch(url); if(!response.ok) throw new Error("Jamendo indisponível");
  const data=await response.json();
  res.json((data.results||[]).filter(t=>t.audio && t.license_ccurl).map(t=>({id:t.id,name:t.name,artist:t.artist_name,audio:t.audio,image:t.album_image,license:t.license_ccurl})));
 } catch(e) { fail(res,502,"Não foi possível consultar o catálogo musical agora."); }
});
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT,()=>console.log(`TFAM rodando na porta ${PORT}`));
