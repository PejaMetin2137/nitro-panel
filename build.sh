#!/bin/sh
# Składa aplikację w jeden plik index.html
cd "$(dirname "$0")"
{ cat src/head.html; cat src/core.js src/sync.js src/restore.js src/pages-finance.js src/pages-debts.js src/pages-shop.js src/pages-settings.js; printf '</script>\n</body>\n</html>\n'; } > "${1:-index.html}"
