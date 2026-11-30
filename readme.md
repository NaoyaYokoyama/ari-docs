# README


## プロジェクト作成時(備忘録）

- git
    - githubでプロジェクト作成
    - git clone

- npm create vite@latest .
    - React
    - TypeScript + React Compiler
    - Oxlint
    - with npm Yes
- npm ライブラリの追加
    - docker compose exec frontend npm install -D @types/node
    - docker compose exec npm install tailwindcss @tailwindcss/vite
    - docker compose exec frontend npm shadcn@latest init
    - docker compose exec frontend npm install @tanstack/react-table
    - docker compose exec frontend npm install react-router-dom
    - docker compose exec frontend npm install @tauri-apps/api
    - docker compose exec frontend npm install prettier prettier-plugin-tailwindcss
    - docker compose exec frontend npm install -D eslint @eslint/js typescript-eslint eslint-plugin-simple-import-sort
    - docker compose exec frontend npm install -D eslint @eslint/js typescript-eslint eslint-plugin-simple-import-sort
    - docker compose exec frontend npm install @uiw/react-md-editor
    - docker compose exec frontend npm install -D @tauri-apps/cli@latest
    - docker compose exec frontend npm install remark-breaks
- cargo
    - cargo install tauri-cli --version "^2.0"


## 開発参加者へ
### 0. 概要

- バックエンド: Rust
- フロントエンド: React
- CSS: Tailwind CSS

### 1. リポジトリを取得

- git clone <repository>
- cd ari-works

### 2. Dockerコマンド

- docker compose build --no-cache
- docker compose up
- docker compose up -d
- docker compose down

### 3. フォーマッター

- ReactはPrettier,ESlint
    docker compose exec frontend npm run format
    docker compose exec frontend npm run lint:fix

## ディレクトリ構成

ari-works/
├── front/
├── back/
├── folder/
├── docker-compose.yml
└── README.md

## 利用規約

無料のソフトウェアです（OSS ではありません）。利用規約は LICENSE を見てください。
v0.4.0 までの版は、配布したときのライセンス（MIT License または GNU AGPL v3）のままです。
