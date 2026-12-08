# 開発・再現ログ（Habit Heatmap App）

このドキュメントは、習慣ログ用ヒートマップアプリ（52 × 7 マス目）をゼロから設計・実装・検証・デプロイするまでの全手順を、**大学生が自分の環境で最初から再現できるレベル**でまとめた作業ログです。

---

## 1. 完成するアプリの概要

余計な統計カードや設定画面を省いた、ミニマルな習慣トラッカー Web アプリです。

- **52 × 7 の正方形ヒートマップ**: 直近 52 週間（364 日・月曜始まり）を表示し、今日を含む週を右端に配置
- **1 色（水色）の ON / OFF トグル**: 1 回タップで水色に塗り、2 回タップで元に戻る
- **Project 名入力**: 画面左上をインライン編集可能（タイトル・SVG・CSV に自動反映）
- **ライトモード / ダークモード**: `ref1.jpg` を参考にしたユニークな配色
- **クラウド保存＆共有**: Cloudflare Workers + Cloudflare KV に保存し、スマホと PC でリアルタイム共有
- **動的 SVG 生成**: `/heatmap.svg` にアクセスするたびに、サーバー上の最新データから `image/svg+xml` を動的生成
- **CSV エクスポート**: `/export.csv` から UTF-8（BOM 付き）の CSV をダウンロード

---

## 2. このセッションでの開発の流れ（時系列）

1. **色彩分析**: 参照画像 `ref1.jpg` を Python (`Pillow`) でピクセルサンプリングし、ライト／ダーク両テーマのカラーパレットを設計。
2. **初期プロトタイプ作成（静的版）**: 依存なしの Vanilla JS（`index.html`, `style.css`, `app.js`）で、`localStorage` 保存・5 段階多色ヒートマップ・クライアント側 SVG/CSV 生成を作成し、Node.js + Python で検証。
3. **GitHub 連携**: ローカルリポジトリを初期化（`.gitignore` で `ref1.jpg` や WSL の `:Zone.Identifier` を除外）、SSH 鍵登録後に `git@github.com:star-field/habit_tracker2026W.git` へ初回 push。GitHub Branch Ruleset の無難な保護設定も整理。
4. **仕様変更・サーバーレス化**:
   - 塗る色を **水色 1 色（1 回押しで塗る / 2 回押しで戻す）** に統一
   - 静的ホスティング（GitHub Pages）から **Cloudflare Workers + KV** 構成へ移行し、クラウド共有とサーバー側での動的 SVG 生成（`/heatmap.svg`）を実現
   - `wrangler` をインストールし、ローカルのモック KV テストで全 API・動的 SVG・CSV を検証済み（現在 Cloudflare ログイン＆本番デプロイ待ち）

---

## 3. 前提環境・必要なツール

手元で再現するには、以下がインストールされている環境（Linux / macOS / WSL2）を用意します。

- **Node.js**（v20 以上推奨）と **npm**
- **Git**
- **Python 3**（任意：画像からの色抽出・SVG の XML 妥当性テストに使用。Pillow が入っていれば色抽出が可能）
- **GitHub アカウント**（ソース管理用）
- **Cloudflare アカウント**（無料プランで Workers + KV が利用可能）

確認コマンド：
```bash
node -v
npm -v
git --version
python3 --version
```

---

## 4. 最終的なディレクトリ構成

```text
tracker2026W/
├── .gitignore       # ref1.jpg, node_modules, .wrangler 等を公開対象から除外
├── package.json     # wrangler の依存と dev / deploy スクリプト
├── wrangler.toml    # Cloudflare Workers の設定（Static Assets + KV）
├── DEVLOG.md        # 本ドキュメント
├── src/
│   ├── worker.js    # バックエンド API・動的 SVG/CSV 配信・静的ファイル配信
│   └── svg.js       # 52×7 カレンダー計算・SVG / CSV 生成の純粋関数
└── public/
    ├── index.html   # ミニマル UI の HTML
    ├── style.css    # ref1.jpg インスパイア配色 + 水色 1 色 + スマホ対応 CSS
    └── app.js       # クラウド同期・Optimistic UI・直列書き込みキュー
```

> **ポイント**: `wrangler.toml` の `[assets] directory = "./public"` に設定することで、公開される静的ファイルは `public/` のみになり、ルートにある `ref1.jpg` や `DEVLOG.md` が誤って配信されるのを防げます。

---

## 5. ゼロからの再現手順

### 5.1 プロジェクト作成と参照画像からの色抽出

ワークスペースを作成し、参照画像 `ref1.jpg` がある状態で代表色を Python でサンプリングしました。

```bash
mkdir -p tracker2026W/src tracker2026W/public
cd tracker2026W
```

色抽出に使ったワンライナー：
```bash
python3 -c "
from PIL import Image
img = Image.open('ref1.jpg').resize((200, 120))
w, h = img.size
print('top-red:', '#%02x%02x%02x' % img.getpixel((w//2, 2)))
print('bottom-blue:', '#%02x%02x%02x' % img.getpixel((w//2, h-5)))
print('paper-left:', '#%02x%02x%02x' % img.getpixel((int(w*0.1), int(h*0.4))))
print('dark-cat:', '#%02x%02x%02x' % img.getpixel((int(w*0.14), int(h*0.15))))
"
```

抽出結果（`top-red: #fa1f17`, `bottom-blue: #1f1d95`, `paper: #d3bec1` 等）をベースに、UI として読みやすく調律し、塗る色を **水色 1 色** に統一したカラーパレットを決定しました。

| 役割 | Light Mode | Dark Mode | 意図 |
|---|---|---|---|
| 背景 (`--bg`) | `#EAE3E5` | `#12113B` | モーヴペーパー地 / 深いミッドナイト・ウルトラマリン |
| ボード (`--surface`) | `#F3EEF0` | `#18164D` | 背景よりわずかに浮くサーフェス |
| 枠線 (`--border`) | `#D5C8CC` | `#2B2970` | 控えめな境界線 |
| 文字 (`--ink`) | `#1B1958` | `#ECE2E5` | ウルトラマリンインク / モーヴホワイト |
| 上端細帯 (`--ribbon`) | `#FA1F17` | `#FA1F17` | `ref1.jpg` 最上部の赤帯への 3px オマージュ |
| 未塗りマス (`--cell-off`) | `#DFD5D8` | `#232163` | 静かに沈む空マス |
| **塗りマス (`--cell-on`)** | **`#24BBE0`** | **`#47DBFF`** | 統一されたクリアな水色（1 色のみ） |

---

### 5.2 `package.json` と `wrangler.toml` の作成

Cloudflare Workers の最新仕様では、1 つの Worker で **API（`src/worker.js`）** と **静的フロントエンド（`public/`）** を同時に配信できます。

- `package.json`: `"type": "module"` を指定し、`devDependencies` に `wrangler` を追加。
- `wrangler.toml`:
  - `main = "src/worker.js"`
  - `[assets]` に `directory = "./public"` と `binding = "ASSETS"`
  - `[[kv_namespaces]]` に `binding = "HABIT_KV"`（`id` は後ほど KV 作成時に取得した実 ID へ置換）

依存のインストール：
```bash
npm install
```

---

### 5.3 バックエンド実装（`src/svg.js` と `src/worker.js`）

#### (1) 52 × 7 カレンダーの日付計算（`src/svg.js`）

タイムゾーンによる「日付が 1 日ズレるバグ」を防ぐのが最大のポイントです。

1. 基準時刻 `nowMs` にタイムゾーンオフセット（デフォルトは JST `+540` 分）を加算して UTC 日付として扱う。
2. 月曜始まり（`Monday = 0 ... Sunday = 6`）にするため、`weekdayIndex = (today.getUTCDay() + 6) % 7` を計算。
3. 今週の月曜 `thisMonday` から `51 × 7 = 357` 日前を開始日 `startMonday` にする。
4. `col = 0..51`, `row = 0..6` でちょうど **364 日分の完全な長方形** を生成する。

#### (2) Cloudflare KV のデータ構造

KV には単一キー `habit_board_v1` で以下の JSON を保存します（1 色 ON/OFF なので最小サイズ）。

```json
{
  "project": "Daily Reading",
  "dates": {
    "2026-12-08": true
  },
  "updatedAt": "2026-12-08T08:10:00.000Z"
}
```

#### (3) エンドポイント設計（`src/worker.js`）

| メソッド & パス | 役割 | 補足 |
|---|---|---|
| `GET /api/state` | 現在の `{ project, dates, updatedAt }` を取得 | `Cache-Control: no-store` |
| `POST /api/toggle` | 指定日の ON/OFF を保存 | Body: `{ "date": "YYYY-MM-DD", "done": true\|false }` |
| `PUT /api/project` | Project 名を保存 | Body: `{ "project": "..." }`（最大 64 文字） |
| `GET /heatmap.svg` | **動的 SVG 生成** | `?theme=light\|dark&tz=540&download=1` に対応。毎回 KV から最新状態を読み `Content-Type: image/svg+xml`・`Cache-Control: no-cache, no-store, must-revalidate` で返却 |
| `GET /export.csv` | **CSV ダウンロード** | `project,date,done` の 365 行（UTF-8 BOM `\uFEFF` 付きで Excel 文字化け防止） |
| その他（`/` 等） | 静的ファイル配信 | `env.ASSETS.fetch(request)` で `public/` を配信 |

#### (4) SVG 生成時のセキュリティ・見た目対策

- **XML エスケープ**: Project 名に `&`, `<`, `>` が入っても壊れないよう `escapeXml()` を必ず通す。
- **角丸クリップ**: 上部の 3px 赤帯がカードの角丸からはみ出ないよう `<clipPath id="card-clip">` を使用。
- **正方形の厳密化**: `<rect width="12" height="12" rx="2">` で必ず正方形を描画。

---

### 5.4 フロントエンド実装（`public/index.html`, `style.css`, `app.js`）

#### (1) ミニマル UI とスマホ最適化

- **余計な要素を置かない**: ヘッダー（Project 名入力・`SVG`・`CSV`・テーマ切替）、52×7 グリッド、フッター（選択中日付・エラー時のみ同期表示）のみ。
- **タップ連打対策**: `.cell` と `.action-btn` に `touch-action: manipulation` を指定し、スマホで連続タップした際にブラウザが拡大ズームするのを防止。
- **レスポンシブ設計**:
  - PC（`> 680px`）: 1 マス `13px` + 隙間 `3px` で 52 週全体を一望。
  - スマホ（`<= 680px`）: 1 マス `16px` + 隙間 `4px` に拡大して押しやすくし、横スクロールコンテナで初期表示時に右端（今日）へ自動スクロール（`heatmapScroll.scrollLeft = heatmapScroll.scrollWidth`）。

#### (2) クラウド同期と競合回避（重要テクニック）

スマホで複数のマスを高速に連続タップしたとき、`fetch('/api/toggle')` を並列に投げると、KV の読み込みと書き込みが交差して片方のタップが消える（Race Condition）ことがあります。

これを防ぐため、`public/app.js` では次の仕組みを採用しました：

1. **Optimistic UI**: タップした瞬間に画面の色を即座に水色（または未塗り）へ切り替え、体感遅延ゼロにする。
2. **直列書き込みキュー（`writeQueue`）**: サーバーへの `POST /api/toggle`・`PUT /api/project` を `Promise` チェーンで 1 件ずつ順番に送信する。
3. **タブ復帰時の自動同期**: `visibilitychange` イベントでタブが再表示されたときに `GET /api/state` を再取得し、スマホ↔PC 間でリロードなしに最新化される（書き込みキューが空のときだけ反映）。
4. **CSV / SVG 直前のフラッシュ**: Project 名入力は 350ms デバウンス保存だが、`CSV` クリック時や `SVG` タッチ時に未送信の変更を即フラッシュしてから取得する。

---

### 5.5 ローカルでの動作検証

コードを書いたら、デプロイ前に構文チェックとモック KV を使った統合テストを実行します。

```bash
# 1. フロントエンド JS の構文チェック
node --check public/app.js

# 2. Worker API / 動的 SVG / CSV の統合テスト（モック KV 注入）
node --input-type=module -e '
import worker from "./src/worker.js";
import fs from "node:fs";

const kvStore = new Map();
const env = {
  HABIT_KV: {
    async get(key, type) {
      const val = kvStore.get(key);
      if (val === undefined) return null;
      return type === "json" ? JSON.parse(val) : val;
    },
    async put(key, val) { kvStore.set(key, val); },
  },
  ASSETS: {
    async fetch(req) { return new Response("STATIC:" + new URL(req.url).pathname); },
  },
};
const req = (path, opts = {}) =>
  worker.fetch(new Request("https://example.workers.dev" + path, opts), env);

// Project 名更新
await req("/api/project", {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ project: "Daily Reading & Yoga" }),
});

// 1回目トグル → ON（水色 #24BBE0）
const t1 = await (await req("/api/toggle", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ date: "2026-12-08" }),
})).json();
if (t1.done !== true) throw new Error("1st toggle failed");

const svgOn = await (await req("/heatmap.svg?theme=light&tz=540")).text();
if (!svgOn.includes("#24BBE0")) throw new Error("Missing cyan fill");
fs.writeFileSync("/tmp/dynamic_light.svg", svgOn);

// 2回目トグル → OFF（元に戻る）
const t2 = await (await req("/api/toggle", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ date: "2026-12-08" }),
})).json();
if (t2.done !== false) throw new Error("2nd toggle failed");

// CSV 検証（ヘッダ1行 + 364日 = 365行）
const csv = await (await req("/export.csv?tz=540")).text();
if (csv.trim().split("\n").length !== 365) throw new Error("CSV line count mismatch");
console.log("ALL WORKER TESTS PASSED!");
'

# 3. 生成された SVG が厳密な XML としてパースできるか確認
python3 -c '
import xml.etree.ElementTree as ET
tree = ET.parse("/tmp/dynamic_light.svg")
root = tree.getroot()
rects = [el for el in root.iter() if el.tag.endswith("rect")]
print("Valid XML!", root.attrib["width"], "x", root.attrib["height"], "rects=", len(rects))
'
```

---

### 5.6 Git / GitHub の設定とブランチ保護（Ruleset）

#### (1) `.gitignore` で不要・非公開ファイルを除外

WSL 環境では Windows 側からコピーした画像に `:Zone.Identifier` が付くことがあるため、参照画像と一緒に除外します。

```gitignore
ref1.jpg
*:Zone.Identifier
.DS_Store
node_modules/
.wrangler/
.dev.vars
```

#### (2) リポジトリ初期化と SSH 鍵での push

```bash
git init -b main
git add .
git commit -m "Initial commit"
git remote add origin git@github.com:<ユーザー名>/<リポジトリ名>.git
```

もし `git push -u origin main` で `Permission denied (publickey)` が出た場合は、SSH 鍵を作成して GitHub の `Settings > SSH and GPG keys` に公開鍵を登録します：

```bash
ssh-keygen -t ed25519 -C "your_email@example.com"
cat ~/.ssh/id_ed25519.pub
# 表示された公開鍵を https://github.com/settings/keys に貼り付け
ssh -T git@github.com   # 接続確認
git push -u origin main
```

#### (3) 個人リポジトリ向けの無難な Branch Ruleset 設定

誤操作で `main` を削除・履歴破壊されないようにする場合（`Settings > Rules > Rulesets > New branch ruleset`）：

- **Ruleset Name**: `protect-main`
- **Enforcement status**: `Active`
- **Target branches**: `Include default branch`
- **Branch rules**（以下 2 つだけチェック、PR 必須などはオフでOK）:
  - `Restrict deletions`
  - `Block force pushes`

---

### 5.7 Cloudflare Workers + KV へのデプロイ手順

#### Step 1: Cloudflare にログイン

```bash
npx wrangler login
```
ブラウザで認証画面が開くので許可します。ログイン確認：
```bash
npx wrangler whoami
```

#### Step 2: Cloudflare KV Namespace を作成

```bash
npx wrangler kv namespace create HABIT_KV
```
出力に表示される `id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"` をコピーし、`wrangler.toml` の `REPLACE_WITH_KV_NAMESPACE_ID` を置き換えます：

```toml
[[kv_namespaces]]
binding = "HABIT_KV"
id = "取得したKVのID"
```

#### Step 3: ローカル開発サーバーでの動作確認（任意）

```bash
npm run dev
```
`http://localhost:8787` をブラウザで開き、マスの ON/OFF・リロード後の永続化・`/heatmap.svg`・`/export.csv` を確認できます。

#### Step 4: 本番デプロイ＆疎通確認

```bash
npm run deploy
```

デプロイ成功時に `https://habit-tracker-2026w.<サブドメイン>.workers.dev` のような公開 URL が表示されます。スマホからも PC からも同じ URL で使えます。

公開後の確認コマンド：
```bash
curl -sI https://habit-tracker-2026w.<サブドメイン>.workers.dev/
curl -s https://habit-tracker-2026w.<サブドメイン>.workers.dev/api/state
curl -sI "https://habit-tracker-2026w.<サブドメイン>.workers.dev/heatmap.svg?theme=light"
```

#### Step 5: GitHub にも最新コードを反映

```bash
git add .
git commit -m "Switch to cyan toggle, Cloudflare Workers KV sync, and dynamic SVG"
git push origin main
```

---

## 6. ハマりやすいポイントまとめ

| 現象・課題 | 原因 | 対策 |
|---|---|---|
| `git push` で `Permission denied (publickey)` | マシンの SSH 公開鍵が GitHub に未登録 | `ssh-keygen` で鍵を作り、`.pub` の中身を GitHub Settings に登録 |
| GitHub Pages でサーバー保存や動的 SVG が動かない | GitHub Pages は静的ファイル専用 | バックエンド＋データ保存ができる Cloudflare Workers + KV を使用 |
| 夜遅くや朝方に「今日」が 1 日ズレる | `toISOString()` が UTC 基準のため JST と 9 時間ズレる | ローカル日付または `tz` オフセット（`+540` 分）で日付キーを生成 |
| スマホでマスを素早く連打すると一部反映されない | 並列リクエストによる KV の読み書き競合（Race Condition） | フロント側で `Promise` による直列書き込みキューを実装 |
| Excel で日本語 Project 名の CSV が文字化けする | UTF-8 に BOM が付いていない | CSV 先頭に `\uFEFF` を付与 |
| SVG URL を開いても古い画像が出る | ブラウザや CDN のキャッシュが残る | `Cache-Control: no-cache, no-store, must-revalidate` ヘッダを返す |
