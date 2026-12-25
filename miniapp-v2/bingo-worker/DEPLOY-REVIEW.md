# ビンゴV3｜本番接続の手引き・検収ゲート
対象はビンゴ専用の新規Workerだけ。既存受付Worker・D1・既存のLINE LIFF設定・メニュー・データには手を触れない。以下は接続予定の構成。実際の公開・認証・運用合格とは区別すること。

## 1. 設定と分離
- Cloudflareアカウント：`7bb41607cf8c1585e9cf166d1609f8c1`。Worker名：`asoboon-bingo-v3-production`。新規SQLite Durable Objectクラス：`BingoGame`、バインディング `GAMES`、移行v1：`new_sqlite_classes: ["BingoGame"]`。既存D1へのバインドなし。
- 候補の司会／モニターorigin：`https://asoboon-bingo-v3-production.asoboon425.workers.dev`（実際のデプロイ先と照合）。`/host` と `/wall` はWorkerアセットから同一originで開く。
- 参加者：`https://asoboon.github.io/asoboon-stamp/miniapp-v2/production/bingo/`。既存GitHub Pagesのこのパスだけにv3参加UIを配置する。既存メニュー・他ページは変更しない。
- 既存LIFF ID：`2009884613-ELc6kolf`、channel：`2009884613`。参加者ページで既存の正規LIFF initを使い、実IDトークンをWorkerでLINE公式verify。トークンのiss・aud・exp・subを照合し、資格のない者は拒否する。
- `MODE=PROD`、`LIVE_ENABLED=false` から開始。正規参加originと司会originを分け、`CALENDAR_JSON` はJST日付を明示（未定・未登録日は休館扱い）。通常平日1、特定日2、土日祝3、定休日0。認証情報は独立した強いランダム値32文字以上の `SESSION_SECRET`・`HOST_ACCESS_SECRET`・`MONITOR_ACCESS_SECRET` をCloudflare Secretに登録。GitHub・設定ファイル・ログ・URLへ書き込まない。公開後に管理者用秘密値を認可済みの方法で引き渡す。
- 設定のWorker名・アカウントが既存受付と異なることを確認して新規デプロイ。既存同名リソースがあるならv1移行を繰り返さず設定・migration履歴を照合する。有料機能・別契約は導入しない。

## 2. 通信
- 参加ページ：厳密なCORS許可先は `https://asoboon.github.io` のみ。OPTIONS・HTTPS・Origin一致を確認。他originや不正roleを拒否。クロスサイトCookieに依存せず短命参加セッションをAuthorizationヘッダで使い、メモリ保持のみ。WebSocket専用の使い捨て30秒チケットをサブプロトコルで送信、URLや永続保存に含めない。再接続時は新しいチケットと前回連番で照合。チケットの期限切れ・二重利用・ゲーム／role違いを拒否。
- 司会／モニター：専用Worker同一originでそれぞれの秘密値を検証し、署名済みHttpOnly・Secure・SameSite Cookieでセッション維持。再ログイン時の同一SID復元、司会単独リース・フェンス・二重操作拒否。モニターに抽選操作権限なし。
- お客様を参加UI以外に誘導しない。参加ボタン以前にカード発行がないこと、実LINEの同一アカウント再入場で同じカードになること、別大会は独立すること、オフライン表示は仮判定だけで景品を二重払いしないことを確認。

## 3. 無料枠、公開前の最終確認
17:19 JSTの確認値：Workers Free $0、今日7,447 / 100,000件（UTC日次）、既存DO未作成。DO無料枠100k req/日・13,000GB-s/日・5M読/100k書/日・5GB。D1は使わないが、Workersはアカウントの総枠を共有する。

`GAME_HTTP_CAP=3500` は大会別アプリ内上限、3大会で最大10,500件の対象DO処理を想定。チケット交換の通常想定は追加約602件／回（1回の全員再接続を含む）。認証・アセット・再試行・拒否したHTTPもWorker側枠を消費しうるので、これはアカウントの絶対上限ではない。実運用開始前・終了後にダッシュボードで当日総量、受付のピーク余裕、DO計測を確認し、受付を優先して余裕を確保する。500msポーリングは禁止、接続失敗はバックオフ・上限を保持。追加料金を一律保証しない。

検収：
1. Workerのデプロイ先・移行クラス・secret存在、明示カレンダー、既存受付のコード・設定が未変更であることを確認。
2. 非公開または隔離条件で、正規originのpreflight・LINE token・役割別認証・WSサブプロトコル・ticket使い捨て・Cookie SID継承、負例を実測。誤origin／不正トークン／wrong role／期限切れ・重複ticketは拒否。
3. iOS・Android実LINE WebViewで既存LIFFから参加、再接続、正式当選／景品引換、司会／モニター同期を確認する。ローカルMiniflare加速試験、実時間耐久試験、実LINE WebView実証を区別すること。
4. 本番公開後も既存受付へ試験リクエストを送らず監視。必要時はビンゴ専用 `LIVE_ENABLED=false` と入口の公開停止で緊急遮断（到達済みHTTPの課金枠は戻らない）。会場モニター・手動進行に縮退し、正本復帰・正式引換の照合を守る。既存整理券受付は止めない。

出典：
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.line.biz/ja/docs/liff/using-user-profile/

## 3. 限定実LINE確認 → 正式開催
1. このアーカイブのWorkerだけを対象に、`MODE=PROD`・`LIVE_ENABLED=false`・`REVIEW_ENABLED=false` のまま専用Workerを作成。実workers.dev URLが設定した `OPERATOR_ORIGIN` と完全一致することを確認する。GET /health が live=false/review=false、/api/calendar は503で受付しない状態。顧客・司会・モニター画面はデータを一般公開しない。
2. Cloudflare Secretとして独立のランダム32文字以上を4つ設定：SESSION_SECRET（セッション署名・仮名化）、HOST_ACCESS_SECRET（司会）、MONITOR_ACCESS_SECRET（表示）、REVIEW_ACCESS_SECRET（認可した限定試験参加者のみ）。値はZIP/GitHub/ログに書かない。通常の営業区分はJST明示カレンダーを設定する（例：実施日が平日特定日なら {"YYYY-MM-DD":"special"}）。
3. 顧客用ファイル public/index.html を指定の既存production/bingo/index.html にコピー（受付・他ページ変更なし。既存あそびメニュー差分は親担当）。LINE既存LIFF登録endpointを確認し、登録endpointがproduction/なら LIFFのパス追加リンク https://liff.line.me/2009884613-ELc6kolf/bingo/ を限定試験者へ案内。実際の登録endpointとリンク先が一致する場合のみ使用する。GitHubページの直接URLは https://asoboon.github.io/asoboon-stamp/miniapp-v2/production/bingo/ 。
4. `LIVE_ENABLED=false` を維持し、`REVIEW_ENABLED=true` のみ設定。限定試験用コードは認可した本人にのみ共有。顧客は本物のLINE IDトークンのサーバー検証＋コード両方が必要。スタッフは別の司会/モニター秘密値。画面上も「限定検収（正式開催ではありません）」。APIセッションとSQLite DOは review:YYYY-MM-DD-N、正式は live:YYYY-MM-DD-N と完全に別のDO ID・独立データベース。ステージ違いのBearerは拒否、チケットも対応DO以外で無効。検収データは本番に転用されない。
5. 正規LINE WebViewから本人認証、明示参加、WS接続、司会単独リース、抽選、正式判定、スタッフ交換、顧客の交換済表示、二重交換拒否を通す。実験参加者以外はコードを配らない。実LINE合格・契約余裕を確認前に一般公開／正式開催禁止。正式開催は REVIEW_ENABLED=false、LIVE_ENABLED=true に明示変更し、限定コードを無効化。同一日を使っても本番新規DB。
6. 緊急停止：両フラグfalse、専用Workerの新規受付停止、必要なら専用入口を非公開に戻す。既存ミニアプリ受付は変更しない。無料枠を守るため拒否HTTPも含め、入口側の利用数と日次予算を監視。実際の既存料金・残量に依存し、上限超過を保証しない。
備考：ブラウザCORSはパスではなく固定originに作用する。GitHub上の他パスを技術的にorigin別にできないため、認可の中心は正式LINEトークン・ゲームスコープ・期限・レビューコード・役割認証。公開ページに本番用の認証コードやトークンを含めない。予約余裕が不足したらビンゴ入口のみ停止。

## 4. 最終隔離結果
- test/production-contract.mjs：Miniflare実Worker・DO・WS、ネットワーク遮断のLINE公式verify形式応答モック。10項目・108 API操作、全合格。75抽選、正式当選、スタッフ引換、顧客WSの交換済反映、二重拒否。レビューコード必須・ステージ分離も確認。実LINE/本番デプロイは未実施。
- test/ui-production-fixture.py：Chromiumの全通信インターセプト視覚試験（架空データ）の7枚。中央巨大ボール撤去の顧客カード画面、正式当選/交換済、スタッフ一覧、モニター。サーバー状態同期は別の上記契約テストで検証。実LINE WebViewの証跡ではない。
- Cloudflare実行上の redirect:error 非対応を検出し manual＋HTTP200厳密許可へ修正。認証値の他サイト転送は許可しない。
- 旧5,685/日（3大会）にWSチケット602/大会、ブラウザcross-origin preflight、認証・静的配信が追加される。DO内部アプリ上限3500/大会＋認証試行上限600/大会、過剰リクエストの拒否も外部Worker枠は消費し得る。改修後全300名の性能試験・実時間耐久・実WebView・本番の残量は別途確認する。既存V3試験ログの数値を改修後実測と混同しない。
