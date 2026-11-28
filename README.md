# Master Duel 対戦記録

対戦記録を自分の Google Drive に保存する静的Webアプリです。1シリーズにつき1つの Google スプレッドシートを作成します。保存形式は v1.x です。

## Google Drive 接続の設定

1. Google Cloud の同じプロジェクトで **Google Drive API・Google Sheets API・Google Picker API** を有効にします。
2. Google Auth Platform で OAuth の対象と同意画面を設定し、`drive.file` スコープを追加します。外部ユーザー向けのテストでは、検証に使うアカウントをテストユーザーとして追加します。
3. 種類が「ウェブ アプリケーション」の OAuth クライアント ID を作り、承認済みの JavaScript 生成元に `http://localhost:4173` を追加します。GitHub Pages 公開時は `https://<ユーザー名>.github.io` も追加します。
4. ブラウザ用 API キーを作成します。ウェブサイトの制限に `http://localhost:4173/*` と `https://docs.google.com/*` を追加し、API の制限に Google Picker API と Google Drive API を指定します。GitHub Pages 公開時は公開サイトの URL パターンも追加します。
5. `google-config.example.js` を `local-google-config.js` にコピーして、`clientId`、`apiKey`、`projectNumber` を設定します。プロジェクト番号には数字の Google Cloud プロジェクト番号を使います。これらはブラウザ向けの値です。OAuth クライアントシークレットは不要です。

[Google Picker の構成手順](https://developers.google.com/workspace/drive/picker/guides/web-picker) · [Google のブラウザ向け認可](https://developers.google.com/identity/oauth2/web/guides/use-token-model)

## 起動と動作確認

```sh
node dev-server.mjs
```

ブラウザで `http://localhost:4173/` を開きます。Google Drive に接続し、保存先、シリーズ、使用デッキを設定してから1戦登録します。ページを開き直して再接続し、同じシリーズの「記録確認」でその1戦を確認します。

接続画面の「このブラウザで接続を保持」で期間を選ぶと、同じブラウザでページを開き直した場合も保存先とシリーズ一覧を復元します。保持の上限は Google が発行したアクセストークンの有効期限です。「保存先の設定」から保持期間を変更できます。

テスト用のモックは `http://localhost:4173/?mode=mock` で開けます。

## GitHub Pages への公開

1. リポジトリの Settings → Pages で Source に GitHub Actions を指定します。
2. リポジトリの Actions 変数に `GOOGLE_CLIENT_ID` と `GOOGLE_PROJECT_NUMBER` を設定し、Actions secret に `GOOGLE_PICKER_API_KEY` を設定します。API キーは配信されたブラウザ用ファイルに含まれるため、Google Cloud の参照元・API 制限が適用される設定を使います。
3. PR が `main` にマージされると「Deploy GitHub Pages」が自動で実行されます。手動で再配信する場合は Actions で同じワークフローを選び、`main` で実行します。公開 URL でフォルダ選択から保存・読み戻しまで試します。
4. 一般公開にあたり、公開した `privacy.html` の URL を Google Auth Platform のプライバシーポリシーに登録します。

[GitHub Pages のカスタムワークフロー](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
