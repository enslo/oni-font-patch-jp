#!/usr/bin/env bash
# コンテナの起動時（postStartCommand）に実行され、ホストの Claude Code 設定をコンテナ側へ取り込む。
#
# ホストの ~/.claude をそのまま書き込み可能で共有すると、コンテナ内のプログラムが hooks や
# プラグインを書き換えられ、次にホストで Claude Code を使ったときにホスト上で実行されてしまう。
# そこで設定は読み取り専用（/mnt/host-claude）で受け取り、コンテナ専用のボリュームへ
# 「ホスト → コンテナ」の片方向でコピーする。コンテナ側で何を書き換えてもホストには届かない。
#
# 注意: ここで取り込む対象は起動のたびにホストの内容で上書きされる。
# コンテナ内で変えた設定を残したい場合は、ホスト側で変更すること。
set -euo pipefail

SRC=/mnt/host-claude
DST="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"

if [ ! -d "$SRC" ]; then
  echo "ホストの Claude Code 設定がマウントされていないため、取り込みをスキップ"
  exit 0
fi

for dir in agents commands output-styles rules skills; do
  if [ -d "$SRC/$dir" ]; then
    rsync -a --delete "$SRC/$dir/" "$DST/$dir/"
  fi
done

# plugins/data はプラグイン自身がデータを保存する場所。コンテナ内で書かれた分を消さないよう対象外にする。
if [ -d "$SRC/plugins" ]; then
  rsync -a --delete --exclude=/data/ "$SRC/plugins/" "$DST/plugins/"
fi

if [ -f "$SRC/settings.json" ]; then
  cp -f "$SRC/settings.json" "$DST/settings.json"
fi

echo "ホストの Claude Code 設定を取り込みました: $DST"
