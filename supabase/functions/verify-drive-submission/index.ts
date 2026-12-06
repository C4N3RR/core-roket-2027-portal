import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return Response.json({ error: "Yalnızca POST desteklenir." }, { status: 405, headers: corsHeaders });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return Response.json({ error: "Oturum bilgisi eksik." }, { status: 401, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: ctx, error: ctxErr } = await supabase.rpc("get_my_portal_context");
    if (ctxErr || !ctx || ctx.status !== "active" || !ctx.member?.driveFolderId) {
      return Response.json(
        { error: "Aktif üyelik veya atanmış Drive klasörü doğrulanamadı." },
        { status: 403, headers: corsHeaders },
      );
    }

    const body = await req.json();
    const { taskId, clientUploadKey, driveFileId, driveAccessToken, memberNote } = body ?? {};
    if (!taskId || !clientUploadKey || !driveFileId || !driveAccessToken) {
      return Response.json({ error: "Teslim doğrulama alanları eksik." }, { status: 400, headers: corsHeaders });
    }
    const cleanMemberNote = typeof memberNote === "string" ? memberNote.trim().slice(0, 500) : "";

    const assignedFolderId: string = ctx.member.driveFolderId;

    const driveRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?fields=id,name,mimeType,parents,size,trashed`,
      {
        headers: { Authorization: `Bearer ${driveAccessToken}` },
        signal: AbortSignal.timeout(15000),
      },
    );

    if (driveRes.status === 401 || driveRes.status === 403) {
      return Response.json(
        { error: "Google Drive erişim izni sona erdi veya kaldırıldı. Klasörü yeniden bağla." },
        { status: 403, headers: corsHeaders },
      );
    }
    if (!driveRes.ok) {
      return Response.json(
        { error: "Dosya Google Drive üzerinde doğrulanamadı." },
        { status: 422, headers: corsHeaders },
      );
    }

    const driveFile = await driveRes.json();
    const fileSize = Number(driveFile.size ?? 0);
    if (
      driveFile.id !== driveFileId ||
      driveFile.trashed ||
      !Array.isArray(driveFile.parents) ||
      driveFile.parents.length !== 1 ||
      driveFile.parents[0] !== assignedFolderId ||
      !Number.isFinite(fileSize) ||
      fileSize <= 0
    ) {
      return Response.json(
        { error: "Dosya beklenen kişisel teslim klasöründe veya geçerli boyutta değil." },
        { status: 422, headers: corsHeaders },
      );
    }

    const { data: saved, error: saveErr } = await supabase.rpc("record_verified_submission", {
      p_task_id: taskId,
      p_client_upload_key: clientUploadKey,
      p_drive_file_id: driveFile.id,
      p_drive_folder_id: assignedFolderId,
      p_file_name: driveFile.name,
      p_mime_type: driveFile.mimeType || "application/octet-stream",
      p_file_size_bytes: fileSize,
      p_member_note: cleanMemberNote,
    });

    if (saveErr) {
      return Response.json({ error: saveErr.message || "Teslim kaydedilemedi." }, { status: 403, headers: corsHeaders });
    }

    return Response.json({ submission: saved }, { status: 200, headers: corsHeaders });
  } catch {
    return Response.json({ error: "Teslim doğrulaması sırasında beklenmeyen hata oluştu." }, { status: 500, headers: corsHeaders });
  }
});
