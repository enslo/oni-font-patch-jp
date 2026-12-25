# Oxygen Not Included - 日本語フォントパッチ

## これはなに？

Klei Entertainment のコロニーシミュレーションゲーム『[Oxygen Not Included](https://www.klei.com/games/oxygen-not-included)』の日本語フォントを、ちょっといい感じにする MOD です。

詳しくは [Steam Workshop のページ](https://steamcommunity.com/sharedfiles/filedetails/?id=3135364297) をご覧ください。

## 使用フォント

- [きんいろサンセリフ](http://getsuren.com/kiniro_series.html)
- [せのびゴシック](https://modi.jpn.org/font_senobi.php)

これらのフォントに収録されていない文字のうち、次のものを追加しています。

- [日本語化 MOD](https://steamcommunity.com/sharedfiles/filedetails/?id=928606476) バージョン 20261216 (2026年12月16日更新) で使われている文字
- Steam Workshop のコメント欄で報告のあった「紲」
- そのほかの JIS 第1水準漢字 (今後使われるときのために用意したもの)

追加した文字は、収録されている文字の部品を組み合わせるなどして、この MOD で独自に作ったものです。フォントの作者によるものではありません。画像は [`fonts/glyphs`](fonts/glyphs) にあります。

このほかの収録されていない文字は、ゲーム標準の Noto Sans CJK JP で表示されます。

## 環境構築

### Dev Container を使う場合

1. `.devcontainer/.env.template` をコピーして `.env` にリネームする
1. 次の通り書き換える
   - `ONI_CLIENT_DLL_PATH` ... ONI がインストールされているディレクトリの、DLL がいっぱい入っている `Managed` ディレクトリへの絶対パス
   - `ONI_LOCAL_DEV_MOD_PATH` ... ユーザーディレクトリにある ONI の MOD ディレクトリへの絶対パス + `/Dev`
1. Dev Container を立ち上げれば開発できるようになっている

### ホスト OS に全部入っている場合 (動作未確認)

1. .NET 10 以降の SDK をインストールする
1. `Directory.Build.props` を次の通り書き換える
   - `GameClientDllPath` ... ↑の `ONI_CLIENT_DLL_PATH` と同じ
   - `LocalDestinationPath` ... ↑の `ONI_LOCAL_DEV_MOD_PATH` と同じ
1. だいたいうまくいくようになっている (はず)

## ビルド

普通の C# プロジェクトと同じようにビルドしてください。

ビルドを行うと、DLL と `resources` ディレクトリの中身が ONI の開発用 MOD ディレクトリに自動的にデプロイされ、ゲームから読み取れるようになります。

フォントのアセットバンドルには、ビルド時に `tools/FontAtlasPatcher` が文字を追加します。元のバンドル (`fonts/bundles`) は変更されません。文字の画像に変更がなければ、この処理は省略されます。

## 文字を追加・修正する

`fonts/glyphs/<フォントアセット名>` に PNG 画像を置いて、ビルドしてください。

Claude Code を使う場合は、`/add-glyph` で字形の作成から任せられます。既存の文字の部品を組み合わせて作ります。手作業で描く場合の決まりは次の通りです。

- ファイル名は `<16進数のコードポイント>_<文字>.png` (例: `5B75_孵.png`)
- 白地に黒で描く。アトラス上の 1px が、画像の 16px にあたる
- 画像の幅が、そのまま送り幅になる
- 画像の上端から 32px 下が、フォントのアセンダーの高さになる
- 画像の高さは、同じフォントの中で揃える

漢字の大きさは、きんいろサンセリフが幅 850px、高さ 864px、せのびゴシックが幅 768px、高さ 976px です。きんいろサンセリフの線の太さは、縦が 150px、横が 75px を基本にしています。

アトラスの空き領域には限りがあります。漢字なら、どちらのフォントにもあと 400 字ほど追加できます。

## 謝辞

- すばらしいフォントを作っていただきありがとうございます。
  - [きんいろ書体シリーズ (きんいろサンセリフ)](http://getsuren.com/kiniro_series.html)
  - [フリーフォントのMODI工場 (せのびゴシック)](https://modi.jpn.org/font_senobi.php)
- 以下の解説にはとても助けられました。
  - [[Oxygen Not Included] MOD作製ことはじめ（日本語版）](https://github.com/pasaran66088459/how_to_create_oni_mods_japanese)
  - [A Guide to Oxygen Not Included Modding](https://github.com/Cairath/Oxygen-Not-Included-Modding)
  - [TextMesh Proを使用したUnity製ゲームのフォントの差し替え方法について](https://steamcommunity.com/sharedfiles/filedetails/?id=2869701209)
- 以下のリポジトリのコードは大いに参考にさせてもらいました。
  - [dershiuan's Mods for Oxygen Not Include](https://github.com/dershiuan/ONI-Mods)
  - [miZyind's ONI Mods](https://github.com/miZyind/ONI-Mods)
  - [Peter Han's Mods for Oxygen Not Included](https://github.com/peterhaneve/ONIMods)
  - [Sgt_Imalas-Oni-Mods](https://github.com/Sgt-Imalas/Sgt_Imalas-Oni-Mods)
