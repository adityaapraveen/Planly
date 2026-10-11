import { defineConfig } from 'prisma/config'
// Client generation needs no provider credentials or running database.
export default defineConfig({ schema: 'prisma/schema.prisma', datasource: { url: 'postgresql://build:build@localhost:5432/build' } })
