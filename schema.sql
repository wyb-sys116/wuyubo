-- AZDC 论坛 · D1 数据库结构
-- 在 Cloudflare 控制台 → Storage & Databases → D1 → 你的库 → Console 里整段粘贴执行

CREATE TABLE IF NOT EXISTS posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT    NOT NULL,
  content      TEXT    NOT NULL,
  category     TEXT    NOT NULL,
  author       TEXT    NOT NULL,
  avatar       TEXT,
  avatar_color TEXT,
  views        INTEGER NOT NULL DEFAULT 0,
  likes        INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS comments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id      INTEGER NOT NULL,
  author       TEXT    NOT NULL,
  avatar       TEXT,
  avatar_color TEXT,
  content      TEXT    NOT NULL,
  likes        INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  email         TEXT,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at DESC);

-- 初始三篇示例帖（不需要可以删掉这一段）
INSERT INTO posts (title, content, category, author, avatar, avatar_color, views, likes, created_at)
SELECT '深入理解 JavaScript 异步编程：从回调到 async/await',
       '在 JavaScript 开发中，异步编程是一个核心概念。本文将带你从最基础的回调函数，一步步理解 Promise，最终掌握 async/await 的使用方法。

## 回调函数
回调函数是 JavaScript 中最基础的异步处理方式，通过将函数作为参数传递，在异步操作完成后执行回调。

## Promise
Promise 是 ES6 引入的异步编程解决方案，解决了回调地狱的问题，提供了更优雅的链式调用。

## async/await
async/await 是基于 Promise 的语法糖，让异步代码看起来像同步代码，大大提升了代码的可读性。',
       '前端', '技术大神', '技', 'from-blue-400 to-blue-600', 1567, 128, 1767225600000
WHERE NOT EXISTS (SELECT 1 FROM posts);

INSERT INTO posts (title, content, category, author, avatar, avatar_color, views, likes, created_at)
SELECT 'Vue3 + TypeScript 最佳实践指南',
       'Vue3 已经发布有一段时间了，配合 TypeScript 使用可以大大提升开发效率和代码质量。本文分享一些在实际项目中总结的最佳实践。

## 项目初始化
使用 create-vue 脚手架创建项目，默认支持 TypeScript。

## 组件写法
推荐使用 script setup 语法糖，代码更简洁，类型推导更友好。',
       '前端', '前端小姐姐', '前', 'from-pink-400 to-pink-600', 2341, 234, 1767140000000
WHERE (SELECT COUNT(*) FROM posts) = 1;

INSERT INTO posts (title, content, category, author, avatar, avatar_color, views, likes, created_at)
SELECT 'MySQL 索引优化完全指南',
       '数据库性能优化中，索引优化是最基础也是最重要的一环。本文将详细介绍 MySQL 索引的原理、类型以及优化技巧。

## 索引原理
B+树结构，支持范围查询和排序。

## 索引类型
主键索引、唯一索引、普通索引、联合索引、全文索引。',
       '数据库', 'DBA老司机', 'D', 'from-orange-400 to-orange-600', 1890, 189, 1767053600000
WHERE (SELECT COUNT(*) FROM posts) = 2;

INSERT INTO comments (post_id, author, avatar, avatar_color, content, likes, created_at)
SELECT 1, '前端小白', '前', 'from-green-400 to-green-600', '讲得太清楚了！终于理解了 async/await', 12, 1767232800000
WHERE EXISTS (SELECT 1 FROM posts WHERE id = 1)
  AND NOT EXISTS (SELECT 1 FROM comments WHERE post_id = 1);

INSERT INTO comments (post_id, author, avatar, avatar_color, content, likes, created_at)
SELECT 1, '码农小王', '码', 'from-purple-400 to-purple-600', '建议补充一下 Promise.all 和 Promise.race 的用法', 8, 1767236400000
WHERE EXISTS (SELECT 1 FROM posts WHERE id = 1)
  AND (SELECT COUNT(*) FROM comments WHERE post_id = 1) = 1;
