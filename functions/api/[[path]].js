/**
 * AZDC 论坛 · Cloudflare Pages Functions 后端
 * 路由前缀：/api/*
 * 数据库绑定：D1，变量名必须叫 DB
 *
 * 接口清单
 *   GET  /api/health
 *   GET  /api/posts?category=&keyword=&sort=time|hot|views
 *   POST /api/posts                     （需登录）
 *   GET  /api/posts/:id                 （同时浏览量 +1）
 *   POST /api/posts/:id/like            （需登录）
 *   POST /api/posts/:id/comments        （需登录）
 *   POST /api/register
 *   POST /api/login
 *   GET  /api/me                        （校验登录态）
 */

const SALT = 'azdc-forum-2026-salt';
const TOKEN_VER = 'v1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,X-User,X-Token',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}
function fail(msg, status = 400) {
  return json({ error: msg }, status);
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const passwordHash = (username, password) => sha256(`${SALT}|${username}|${password}`);
const makeToken = (username, hash) => sha256(`${username}:${hash}:${TOKEN_VER}`);

/** 校验请求头里的身份，返回用户名或 null */
async function currentUser(request, env) {
  const username = request.headers.get('X-User') || '';
  const token = request.headers.get('X-Token') || '';
  if (!username || !token) return null;
  const row = await env.DB.prepare('SELECT username, password_hash FROM users WHERE username = ?')
    .bind(username)
    .first();
  if (!row) return null;
  const expect = await makeToken(row.username, row.password_hash);
  return token === expect ? row.username : null;
}

function avatarOf(name) {
  return (name || '?').trim().charAt(0).toUpperCase();
}

const COLORS = [
  'from-blue-400 to-blue-600',
  'from-pink-400 to-pink-600',
  'from-orange-400 to-orange-600',
  'from-purple-400 to-purple-600',
  'from-green-400 to-green-600',
  'from-teal-400 to-teal-600',
  'from-red-400 to-red-600',
  'from-indigo-400 to-indigo-600',
];

function colorOf(name) {
  let sum = 0;
  for (const ch of name || '') sum += ch.codePointAt(0);
  return COLORS[sum % COLORS.length];
}

/** 统一输出格式，前端直接可用 */
function shapePost(row) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    category: row.category,
    author: row.author,
    avatar: row.avatar || avatarOf(row.author),
    avatar_color: row.avatar_color || colorOf(row.author),
    views: row.views || 0,
    likes: row.likes || 0,
    comments: row.comments || 0,
    created_at: row.created_at,
  };
}

function shapeComment(row) {
  return {
    id: row.id,
    author: row.author,
    avatar: row.avatar || avatarOf(row.author),
    avatar_color: row.avatar_color || colorOf(row.author),
    content: row.content,
    likes: row.likes || 0,
    created_at: row.created_at,
  };
}

const POST_LIST_SQL = `
  SELECT p.*, (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments
  FROM posts p
`;

/**
 * 首次访问自动建表（幂等）。
 * 这样即使忘记在控制台执行 schema.sql，站点也不会 500。
 * 示例数据仍需手动执行 schema.sql 里的 INSERT 部分。
 */
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      category TEXT NOT NULL,
      author TEXT NOT NULL,
      avatar TEXT,
      avatar_color TEXT,
      views INTEGER NOT NULL DEFAULT 0,
      likes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      author TEXT NOT NULL,
      avatar TEXT,
      avatar_color TEXT,
      content TEXT NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      email TEXT,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at DESC)'),
  ]);
  schemaReady = true;
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const method = request.method;

  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  if (!env.DB) {
    return fail('数据库未绑定：请在 Pages 设置里把 D1 数据库绑定为变量名 DB', 500);
  }

  const seg = (params.path || []).filter((s) => s !== undefined && s !== '');
  const [a, b, c] = seg;

  try {
    await ensureSchema(env);

    // ---------- 健康检查 ----------
    if (a === 'health') {
      const t = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts').first();
      return json({ ok: true, posts: t ? t.n : 0, time: Date.now() });
    }

    // ---------- /api/me ----------
    if (a === 'me') {
      const u = await currentUser(request, env);
      if (!u) return fail('登录已过期', 401);
      return json({ username: u });
    }

    // ---------- 注册 / 登录 ----------
    if (a === 'register' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const username = (body.username || '').trim();
      const password = body.password || '';
      if (!username || !password) return fail('用户名和密码不能为空');
      if (username.length < 2 || username.length > 20) return fail('用户名长度需在 2-20 个字符');
      if (/\s/.test(username)) return fail('用户名不能包含空格');
      if (password.length < 6) return fail('密码至少 6 位');

      const exists = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
      if (exists) return fail('用户名已存在');

      const hash = await passwordHash(username, password);
      await env.DB.prepare(
        'INSERT INTO users (username, password_hash, email, created_at) VALUES (?, ?, ?, ?)'
      )
        .bind(username, hash, (body.email || '').trim(), Date.now())
        .run();

      return json({ success: true, username, token: await makeToken(username, hash) });
    }

    if (a === 'login' && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const username = (body.username || '').trim();
      const password = body.password || '';
      if (!username || !password) return fail('请输入用户名和密码');

      const row = await env.DB.prepare('SELECT username, password_hash FROM users WHERE username = ?')
        .bind(username)
        .first();
      if (!row) return fail('用户名或密码错误');
      const hash = await passwordHash(username, password);
      if (hash !== row.password_hash) return fail('用户名或密码错误');

      return json({ success: true, username: row.username, token: await makeToken(row.username, hash) });
    }

    // ---------- 帖子列表 / 发帖 ----------
    if (a === 'posts' && !b) {
      if (method === 'GET') {
        const url = new URL(request.url);
        const category = url.searchParams.get('category') || '';
        const keyword = (url.searchParams.get('keyword') || '').trim();
        const sort = url.searchParams.get('sort') || 'time';

        const where = [];
        const binds = [];
        if (category && category !== 'all') {
          where.push('p.category = ?');
          binds.push(category);
        }
        if (keyword) {
          where.push('(p.title LIKE ? OR p.content LIKE ? OR p.author LIKE ?)');
          const like = `%${keyword}%`;
          binds.push(like, like, like);
        }
        let sql = POST_LIST_SQL;
        if (where.length) sql += ' WHERE ' + where.join(' AND ');
        sql +=
          sort === 'hot'
            ? ' ORDER BY p.likes DESC, p.id DESC'
            : sort === 'views'
            ? ' ORDER BY p.views DESC, p.id DESC'
            : ' ORDER BY p.created_at DESC, p.id DESC';
        sql += ' LIMIT 300';

        const { results } = await env.DB.prepare(sql).bind(...binds).all();
        return json(results.map(shapePost));
      }

      if (method === 'POST') {
        const user = await currentUser(request, env);
        if (!user) return fail('请先登录', 401);

        const body = await request.json().catch(() => ({}));
        const title = (body.title || '').trim();
        const content = (body.content || '').trim();
        const category = (body.category || '').trim();
        if (!title || !content || !category) return fail('标题、分类和正文都不能为空');
        if (title.length > 120) return fail('标题请控制在 120 字以内');
        if (content.length > 20000) return fail('正文请控制在 20000 字以内');

        const now = Date.now();
        const res = await env.DB.prepare(
          `INSERT INTO posts (title, content, category, author, avatar, avatar_color, views, likes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`
        )
          .bind(title, content, category, user, avatarOf(user), colorOf(user), now)
          .run();

        return json({
          id: res.meta.last_row_id,
          title,
          content,
          category,
          author: user,
          avatar: avatarOf(user),
          avatar_color: colorOf(user),
          views: 0,
          likes: 0,
          comments: 0,
          created_at: now,
        });
      }
    }

    // ---------- 帖子详情 / 点赞 / 评论 ----------
    if (a === 'posts' && b) {
      const id = Number(b);
      if (!Number.isFinite(id)) return fail('帖子编号无效');

      if (!c && method === 'GET') {
        await env.DB.prepare('UPDATE posts SET views = views + 1 WHERE id = ?').bind(id).run();
        const row = await env.DB.prepare(POST_LIST_SQL + ' WHERE p.id = ?').bind(id).first();
        if (!row) return fail('帖子不存在', 404);
        const { results: comments } = await env.DB.prepare(
          'SELECT * FROM comments WHERE post_id = ? ORDER BY created_at DESC'
        )
          .bind(id)
          .all();
        return json({ ...shapePost(row), commentList: comments.map(shapeComment) });
      }

      if (c === 'like' && method === 'POST') {
        const user = await currentUser(request, env);
        if (!user) return fail('请先登录', 401);
        const res = await env.DB.prepare('UPDATE posts SET likes = likes + 1 WHERE id = ?').bind(id).run();
        if (!res.meta.changes) return fail('帖子不存在', 404);
        const row = await env.DB.prepare('SELECT likes FROM posts WHERE id = ?').bind(id).first();
        return json({ likes: row.likes });
      }

      if (c === 'comments' && method === 'POST') {
        const user = await currentUser(request, env);
        if (!user) return fail('请先登录', 401);
        const body = await request.json().catch(() => ({}));
        const content = (body.content || '').trim();
        if (!content) return fail('评论内容不能为空');
        if (content.length > 2000) return fail('评论请控制在 2000 字以内');

        const exists = await env.DB.prepare('SELECT id FROM posts WHERE id = ?').bind(id).first();
        if (!exists) return fail('帖子不存在', 404);

        const now = Date.now();
        const res = await env.DB.prepare(
          `INSERT INTO comments (post_id, author, avatar, avatar_color, content, likes, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?)`
        )
          .bind(id, user, avatarOf(user), colorOf(user), content, now)
          .run();

        return json(
          shapeComment({
            id: res.meta.last_row_id,
            author: user,
            avatar: avatarOf(user),
            avatar_color: colorOf(user),
            content,
            likes: 0,
            created_at: now,
          })
        );
      }
    }

    return fail('接口不存在', 404);
  } catch (e) {
    return fail('服务器错误：' + (e && e.message ? e.message : String(e)), 500);
  }
}
