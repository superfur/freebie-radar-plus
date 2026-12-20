#!/usr/bin/env bash
# 同步原仓库（ZiChuanLan/freebie-radar）的更新到本仓库。每次同步更新两条线：
#   main  原版镜像：和原仓库 main 保持一模一样，只快进、不放我们的改动
#   plus  定制版：新界面 + bun + 我们自己的功能，把原仓库的更新合并进来
#
#   bash scripts/sync-upstream.sh            只看报告：落后多少、哪些文件会冲突、各有几处（不改任何东西）
#   bash scripts/sync-upstream.sh --mirror   只把 main 快进到原仓库最新并推送
#   bash scripts/sync-upstream.sh --merge    先更新 main 镜像，再在 sync/upstream-<日期> 分支上把更新合进定制版
#   bash scripts/sync-upstream.sh --check    跑合并后的全套检查：类型检查、单测、i18n、构建
#   bash scripts/sync-upstream.sh --auto     给每天的定时任务用：没有冲突且检查全过就自动合回当前分支，
#                                            否则什么都不合、留下报告。不推送，不更新 main 镜像。
#
# --auto 的退出码：0 已是最新或已合并；2 有冲突要人处理；3 合并后检查没过（留在 sync 分支上）；4 拉取失败或工作区不干净。
# 合并不会直接动当前分支：先在 sync 分支上合好、检查通过，再合回来。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

MODE=${1:-}
UP=${UPSTREAM_REMOTE:-upstream}
UB=${UPSTREAM_BRANCH:-main}
URL=https://github.com/ZiChuanLan/freebie-radar.git
# 有些网络下 HTTPS 连不上 github.com 而 SSH 可以：HTTPS 失败后改走这个地址
SSH_URL=${UPSTREAM_SSH_URL:-git@github.com:ZiChuanLan/freebie-radar.git}

# 给可能卡住的网络命令加时限（没有 timeout 命令的环境就直接跑）
limit() {
  local s=$1
  shift
  if command -v timeout >/dev/null 2>&1; then timeout "$s" "$@"; else "$@"; fi
}

# 拉取原仓库：HTTPS 两次，不行再走 SSH 三次（SSH 传输中途断开很常见，重试通常能过）
fetch_upstream() {
  local i
  for i in 1 2; do
    limit 60 git fetch "$UP" --tags --quiet 2>/dev/null && return 0
  done
  echo "HTTPS 拉取失败，改走 SSH：$SSH_URL" >&2
  for i in 1 2 3; do
    GIT_SSH_COMMAND="ssh -o ConnectTimeout=20 -o BatchMode=yes -o ServerAliveInterval=10" \
      limit 120 git fetch "$SSH_URL" "+refs/heads/$UB:refs/remotes/$UP/$UB" --tags --quiet 2>/dev/null && return 0
  done
  return 1
}

# 检查输出放哪：默认系统临时目录，可用 SYNC_LOG_DIR 指定
LOG_DIR=${SYNC_LOG_DIR:-${TMPDIR:-/tmp}/radar-sync-$$}
mkdir -p "$LOG_DIR"

# 合并后的全套检查。i18n 一定要跑：原仓库的检查比我们严，界面里漏翻的文案只有它能报出来。
run_checks() {
  local runner=bun step
  command -v bun >/dev/null 2>&1 || runner=npm
  for step in typecheck test i18n:check build; do
    local log="$LOG_DIR/${step//:/-}.log"
    echo "== 检查：$step"
    if ! "$runner" run "$step" >"$log" 2>&1; then
      echo "   没过，完整输出在 $log，最后几行："
      tail -n 15 "$log" | sed "s/^/     /"
      return 1
    fi
  done
  echo "检查全部通过。"
}

if [ "$MODE" = "--check" ]; then
  run_checks
  exit $?
fi

git remote get-url "$UP" >/dev/null 2>&1 || git remote add "$UP" "$URL"
if ! fetch_upstream; then
  echo "警告：原仓库拉取失败（HTTPS 和 SSH 都不通）。"
  if [ "$MODE" = "--merge" ] || [ "$MODE" = "--auto" ] || [ "$MODE" = "--mirror" ]; then exit 4; fi
  git rev-parse --verify -q "$UP/$UB" >/dev/null || exit 4
  echo "下面的报告用的是本地上次拉到的 $UP/$UB（$(git log -1 --format="%h %ad" --date=short "$UP/$UB")），可能已经过时。"
fi
limit 60 git fetch origin main --quiet 2>/dev/null || true

# ---- 原版镜像：origin/main 跟随原仓库（--auto 不碰它：定时任务不推送）----
if [ "$MODE" != "--auto" ] && git rev-parse --verify -q origin/main >/dev/null; then
  mirror_behind=$(git rev-list --count "origin/main..$UP/$UB")
  mirror_ahead=$(git rev-list --count "$UP/$UB..origin/main")
  echo "原版镜像 main: 落后原仓库 $mirror_behind 个提交"
  if [ "$mirror_ahead" != 0 ]; then
    echo "  警告：main 上有 $mirror_ahead 个原仓库没有的提交，镜像不再干净，不会自动推送。"
  elif [ "$mirror_behind" != 0 ] && { [ "$MODE" = "--mirror" ] || [ "$MODE" = "--merge" ]; }; then
    git push origin "$UP/$UB:refs/heads/main" # 只允许快进，非快进会被拒绝
    echo "  main 已快进到 $(git describe --tags --always "$UP/$UB")"
  fi
fi
if [ "$MODE" = "--mirror" ]; then exit 0; fi

cur=$(git branch --show-current)
base=$(git merge-base HEAD "$UP/$UB")
behind=$(git rev-list --count "HEAD..$UP/$UB")
desc=$(git describe --tags --always "$UP/$UB")

echo "当前分支: $cur    上游: $UP/$UB ($desc)    共同基线: $(git log -1 --format="%h %ad" --date=short "$base")"
if [ "$behind" = 0 ]; then
  echo "已是最新，上游没有新提交。"
  exit 0
fi

echo
echo "== 上游新提交（$behind 个）"
git log --date=short --format="  %ad %h %s" "HEAD..$UP/$UB"

echo
echo "== 上游改动的文件，按目录"
git diff --name-only "$base" "$UP/$UB" |
  awk -F/ '{k=($1=="src")?$1"/"$2:$1; n[k]++} END{for(k in n)printf "  %3d %s\n", n[k], k}' | sort -rn

# 数据库迁移和依赖变化要提前知道：前者升级前得备份 data/，后者要重新生成 bun.lock
if ! git diff --quiet "$base" "$UP/$UB" -- src/server/db.ts src/server/migrate.ts; then
  echo
  echo "== 注意：上游改了数据库迁移，升级运行中的服务前先备份 data/ 目录"
fi
deps_changed=0
if ! git diff --quiet "$base" "$UP/$UB" -- package.json; then
  deps_changed=1
  echo
  echo "== 注意：上游改了 package.json，合并后要 bun install 重新生成 bun.lock"
fi

dirty=$(git status --porcelain | wc -l)
echo
if [ "$dirty" != 0 ]; then
  # 预检是拿已提交的 HEAD 在内存里合，不碰工作区，所以只看报告时照常往下走；真要合并才必须先提交
  if [ "$MODE" = "--merge" ] || [ "$MODE" = "--auto" ]; then
    echo "工作区有 $dirty 处未提交的改动：先提交，才能合并。"
    exit 4
  fi
  echo "提示：工作区有 $dirty 处未提交的改动，下面的预检只算已提交的内容。"
fi

# ---- 冲突预检：在内存里真合一次，不动工作区 ----
# pnpm-lock.yaml 我们早就删了（换成 bun.lock），上游一改依赖它就报「一边删一边改」。
# 这种冲突的解法固定是删掉，不算要人处理的。
echo "== 冲突预检"
conflicts=""
if out=$(git merge-tree --write-tree --name-only HEAD "$UP/$UB" 2>&1); then
  echo "  可以无冲突合并。"
else
  tree=$(echo "$out" | head -n 1)
  conflicts=$(echo "$out" | sed -n "2,/^\$/p" | sed "/^\$/d" | grep -vx "pnpm-lock.yaml" || true)
  if [ -z "$conflicts" ]; then
    echo "  只有 pnpm-lock.yaml 一处（固定删除，自动处理），其余可以无冲突合并。"
  else
    web_n=0
    other_n=0
    echo "  要人处理的冲突（文件 / 几处 / 冲突区行数）："
    while IFS= read -r f; do
      body=$(git show "$tree:$f" 2>/dev/null || true)
      hunks=$(printf "%s\n" "$body" | grep -c "^<<<<<<<" || true)
      lines=$(printf "%s\n" "$body" | awk '/^<<<<<<</{c=1} c{n++} /^>>>>>>>/{c=0} END{print n+0}')
      case "$f" in
        src/web/*)
          kind="界面"
          web_n=$((web_n + 1))
          ;;
        *)
          kind="其它"
          other_n=$((other_n + 1))
          ;;
      esac
      if [ "$hunks" = 0 ]; then
        printf "    [%s] %s  一边删除、一边修改\n" "$kind" "$f"
      else
        printf "    [%s] %s  %s 处 / %s 行\n" "$kind" "$f" "$hunks" "$lines"
      fi
    done <<<"$conflicts"
    echo "  合计：界面 $web_n 个，其它 $other_n 个。"
    if [ "$web_n" != 0 ]; then
      echo "  界面文件不要按文本解冲突：先全部取我们的版本（shadcn），再把上游这次的改动照意思重做一遍。"
      echo "  看上游对某个文件改了什么：git diff $(git rev-parse --short "$base") $UP/$UB -- <文件>"
    fi
  fi
fi

# 界面已整体重写成 shadcn：上游新加的界面组件会原样带进来，样式是旧写法，合并后要看一眼
web_new=$(git diff --name-only --diff-filter=A "$base" "$UP/$UB" -- "src/web/**/*.tsx" || true)
if [ -n "$web_new" ]; then
  echo
  echo "== 上游新加的界面组件（原样带入，合并后看一眼样式是否要改成 shadcn 写法）"
  echo "$web_new" | sed "s/^/  /"
fi

if [ "$MODE" != "--merge" ] && [ "$MODE" != "--auto" ]; then exit 0; fi

if [ "$MODE" = "--auto" ] && [ -n "$conflicts" ]; then
  echo
  echo "有冲突，自动模式到此为止，什么都没合。处理方法：bash scripts/sync-upstream.sh --merge"
  exit 2
fi

# ---- 在 sync 分支上合并 ----
br="sync/upstream-$(date +%Y%m%d)"
n=2
while git rev-parse --verify -q "refs/heads/$br" >/dev/null; do
  br="sync/upstream-$(date +%Y%m%d)-$n"
  n=$((n + 1))
done
echo
git switch -q -c "$br"
git merge --no-ff --no-commit "$UP/$UB" >/dev/null 2>&1 || true
# 固定处理：pnpm-lock.yaml 一律删掉
git rm -q -f --ignore-unmatch pnpm-lock.yaml >/dev/null 2>&1 || true
left=$(git diff --name-only --diff-filter=U)
if [ -n "$left" ]; then
  echo "已在 $br 上开始合并，下面这些文件有冲突待解决："
  echo "$left" | sed "s/^/  /"
  echo "解决后：bun install（上游改过 package.json 时）→ git add -A → git commit → bash scripts/sync-upstream.sh --check"
  exit 2
fi
if [ "$deps_changed" = 1 ] && command -v bun >/dev/null 2>&1; then
  echo "== 上游改了依赖，重新生成 bun.lock"
  if ! bun install >"$LOG_DIR/install.log" 2>&1; then
    echo "   bun install 没过，完整输出在 $LOG_DIR/install.log，最后几行："
    tail -n 10 "$LOG_DIR/install.log" | sed "s/^/     /"
    exit 3
  fi
  git add bun.lock
fi
git commit -q -m "chore(sync): 合并上游 $desc（$behind 个提交）"
echo "已在 $br 上合并完成（$behind 个提交，到 $desc）。"

if [ "$MODE" = "--merge" ]; then
  echo "接着跑：bash scripts/sync-upstream.sh --check，通过后切回 $cur 执行 git merge --no-ff $br"
  exit 0
fi

# ---- 自动模式：检查全过才合回去 ----
if ! run_checks; then
  echo
  echo "检查没过，留在 $br 上没有合回 $cur。修好后提交，再跑 --check。"
  exit 3
fi
git switch -q "$cur"
git merge -q --no-ff "$br" -m "merge: 同步上游 $desc"
git branch -q -d "$br"
echo
echo "已合回 $cur（没有推送）。要让运行中的服务用上新代码，还得重新构建镜像。"
