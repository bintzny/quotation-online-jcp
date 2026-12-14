-- CreateTable
CREATE TABLE "line_link" (
    "userId" TEXT NOT NULL,
    "lineUserId" TEXT NOT NULL,
    "linkedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blockedAt" TIMESTAMPTZ(3),

    CONSTRAINT "line_link_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "line_link_code" (
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "line_link_code_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "line_link_lineUserId_key" ON "line_link"("lineUserId");

-- CreateIndex
CREATE UNIQUE INDEX "line_link_code_codeHash_key" ON "line_link_code"("codeHash");

-- AddForeignKey
ALTER TABLE "line_link" ADD CONSTRAINT "line_link_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "line_link_code" ADD CONSTRAINT "line_link_code_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
