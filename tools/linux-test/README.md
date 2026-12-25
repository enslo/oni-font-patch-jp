# Linux での動作確認

Linux ネイティブ版のゲームを、コンテナの中の Steam から起動する。画面はブラウザで見る。GPU は使わず CPU で描画するので、動きは遅い。フォントの表示を確かめるためのもので、遊ぶためのものではない。

## 起動

Docker が使えるホスト側のターミナルで、リポジトリのルートから実行する。Dev Container の中では使えない。

- 空き容量が 20GB ほど必要
- 同じアカウントの Steam が Windows などで動いていれば、終了しておく。動いていると、インストールの代わりに、そちらからの配信(Stream)を勧められる

```bash
docker compose --env-file .devcontainer/.env -f tools/linux-test/compose.yml up --build
```

ブラウザで <http://localhost:6080/vnc.html?autoconnect=true&resize=scale> を開く。Steam の更新が終わると、ログイン画面が出る。

ログイン情報とゲームは Docker のボリュームに保存され、次回からは省略される。画面にはパスワードがかからないが、このマシンからしか接続できない。

## 確認

1. Steam でゲームをインストールして起動する
1. MOD 画面で日本語化 MOD と、開発版の Japanese Font Patch を有効にする。Workshop 版は無効にする
1. 再起動して、文字が黒く塗りつぶされていないことを確かめる

何も指定しなければ、ゲームは OpenGL で動く。

ログは次のように取り出す。

```bash
docker compose --env-file .devcontainer/.env -f tools/linux-test/compose.yml cp \
  'steam:/home/steam/.config/unity3d/Klei/Oxygen Not Included/Player.log' Player.log
```

MOD を作り直したときは、`Ctrl+C` で止めて起動し直す。開発用の MOD フォルダの中身が、起動時にコピーされる。Steam が終了するまで 1 分ほど待つことがある。`Ctrl+C` を 2 回押すと強制終了になり、Steam のファイルが壊れるおそれがある。

Steam が起動しなくなったときは、下の「片付け」のコマンドで消してからやり直す。

## 片付け

`--volumes` を付けると、ログイン情報とゲームも消える。

```bash
docker compose --env-file .devcontainer/.env -f tools/linux-test/compose.yml down --volumes
```
