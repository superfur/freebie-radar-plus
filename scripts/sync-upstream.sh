#!/usr/bin/env bash
# 同步原仓库（ZiChuanLan/freebie-radar）的更新到本仓库。每次同步更新两条线：
#   main  原版镜像：和原仓库 main 保持一模一样，只快进、不放我们的改动
#   plus  定制版：新界面 + bun + 我们自己的功能，把原仓库的更新合并进来
#
#   bash scripts/sync-upstream.sh            只看报告：两条线各落后多少、哪些文件重叠、会不会冲突
#   bash scripts/sync-upstream.sh --mirror   只把 main 快进到原仓库最新并推送
#   bash scripts/sync-upstream.sh --merge    先更新 main 镜像，再在 sync/upstream-<日期> 分支上把更新合进定制版
#
# 合并不会直接动当前分支：先在 sync 分支上合好、跑完 typecheck / test / build，再合回来。
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

UP=${UPSTREAM_REMOTE:-upstream}
UB=${UPSTREAM_BRANCH:-main}
URL=https://github.com/ZiChuanLan/freebie-radar.git

git remote get-url "$UP" >/dev/null 2>&1 || git remote add "$UP" "$URL"
git fetch "$UP" --tags --quiet
git fetch origin main --quiet 2>/dev/null || true

# ---- 原版镜像：origin/main 跟随原仓库 ----
if git rev-parse --verify -q origin/main >/dev/null; then
  mirror_behind=$(git rev-list --count "origin/main..$UP/$UB")
  mirror_ahead=$(git rev-list --count "$UP/$UB..origin/main")
  echo "原版镜像 main: 落后原仓库 $mirror_behind 个提交"
  if [ "$mirror_ahead" != 0 ]; then
    echo "  警告：main 上有 $mirror_ahead 个原仓库没有的提交，镜像不再干净，不会自动推送。"
  elif [ "$mirror_behind" != 0 ] && { [ "${1:-}" = "--mirror" ] || [ "${1:-}" = "--merge" ]; }; then
    git push origin "$UP/$UB:refs/heads/main"   # 只允许快进，非快进会被拒绝
    echo "  main 已快进到 $(git describe --tags --always "$UP/$UB")"
  fi
fi
[ "${1:-}" = "--mirror" ] && exit 0

cur=$(git branch --show-current)
base=$(git merge-base HEAD "$UP/$UB")
behind=$(git rev-list --count "HEAD..$UP/$UB")

echo "当前分支: $cur    上游: $UP/$UB    共同基线: $(git log -1 --format='%h %ad' --date=short "$base")"
if [ "$behind" = 0 ]; then echo "已是最新，上游没有新提交。"; exit 0; fi

echo
echo "== 上游新提交（$behind 个）"
git log --date=short --format='  %ad %h %s' "HEAD..$UP/$UB"

echo
echo "== 上游改动的文件，按目录"
git diff --name-only "$base" "$UP/$UB" | awk -F/ '{k=($1=="src")?$1"/"$2:$1; n[k]++} END{for(k in n)printf "  %3d %s\n", n[k], k}' | sort -rn

ours=$( (git diff --name-only "$base" HEAD; git diff --name-only HEAD; git ls-files --others --exclude-standard) | sort -u)
theirs=$(git diff --name-only "$base" "$UP/$UB" | sort -u)
overlap=$(comm -12 <(echo "$ours") <(echo "$theirs") || true)

echo
echo "== 两边都改过的文件（需要人工看）"
if [ -n "$overlap" ]; then echo "$overlap" | sed 's/^/  /'; else echo "  无"; fi

# 界面已整体重写成 shadcn：上游对这些文件的改动不能直接合，要照着意思在新界面里重做
web=$(echo "$theirs" | grep '^src/web/' || true)
if [ -n "$web" ]; then
  echo
  echo "== 上游的界面改动（要在 shadcn 界面里手工跟进）"
  echo "$web" | sed 's/^/  /'
fi

dirty=$(git status --porcelain | wc -l)
echo
if [ "$dirty" != 0 ]; then
  echo "工作区有 $dirty 处未提交的改动：先提交，才能做冲突预检和合并。"
  exit 0
fi

echo "== 冲突预检"
if out=$(git merge-tree --write-tree --name-only HEAD "$UP/$UB" 2>&1); then
  echo "  可以无冲突合并。"
else
  echo "  有冲突的文件："
  echo "$out" | sed -n '2,/^$/p' | sed '/^$/d; s/^/    /'
fi

if [ "${1:-}" = "--merge" ]; then
  br="sync/upstream-$(date +%Y%m%d)"
  git switch -c "$br"
  if git merge --no-ff "$UP/$UB" -m "chore(sync): 合并上游 $(git describe --tags --always "$UP/$UB")"; then
    echo "已在 $br 上合并完成。接着跑：bun install && bun run typecheck && bun run test && bun run build"
  else
    echo "已在 $br 上开始合并，有冲突待解决（git status 查看）。解决后 git commit，再跑检查。"
  fi
fi
