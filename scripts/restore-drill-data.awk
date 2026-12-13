# Extract only the application's COPY streams and the public sequence positions
# produced by pg_dump --quote-all-identifiers. Never replay a managed schema.
copying {
  if (app) print
  if ($0 == "\\.") copying = 0
  next
}
/^COPY / {
  copying = 1
  app = /^COPY "public"\."[a-z_][a-z0-9_]*" \(.*\) FROM stdin;$/
  if (app) print
  next
}
/^SELECT pg_catalog\.setval\('"public"\."[a-z_][a-z0-9_]*"', [0-9]+, (true|false)\);$/ { print }
END { if (copying) exit 1 }
