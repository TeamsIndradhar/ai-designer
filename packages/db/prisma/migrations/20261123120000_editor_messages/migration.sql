-- CreateTable
CREATE TABLE "editor_messages" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "design_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "piece_ids" JSONB NOT NULL DEFAULT '[]',
    "cause" TEXT,
    "state" TEXT NOT NULL,
    "answer" TEXT,
    "answer_cause" TEXT,
    "answered_by" UUID,
    "answered_at" TIMESTAMPTZ(6),
    "payload" JSONB,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "editor_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "editor_messages_organization_id_design_id_created_at_idx" ON "editor_messages"("organization_id", "design_id", "created_at");

-- CreateIndex
CREATE INDEX "editor_messages_design_id_cause_idx" ON "editor_messages"("design_id", "cause");

-- AddForeignKey
ALTER TABLE "editor_messages" ADD CONSTRAINT "editor_messages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editor_messages" ADD CONSTRAINT "editor_messages_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
