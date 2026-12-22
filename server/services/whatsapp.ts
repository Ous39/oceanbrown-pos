import { Buffer } from "buffer";

type ReceiptMediaType = "pdf" | "image";

interface SendWhatsAppReceiptArgs {
  to: string;
  invoiceNumber: string;
  message?: string;
  mediaType: ReceiptMediaType;
  fileBuffer: Buffer;
}

function normalizeWhatsAppPhone(phone: string): string {
  const cleaned = String(phone || "").replace(/[^\d]/g, "");
  if (!cleaned) {
    throw new Error("A valid WhatsApp phone number is required");
  }
  return cleaned;
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

async function uploadMedia(
  buffer: Buffer,
  mediaType: ReceiptMediaType,
): Promise<string> {
  const phoneNumberId = getRequiredEnv("WHATSAPP_PHONE_NUMBER_ID");
  const accessToken = getRequiredEnv("WHATSAPP_ACCESS_TOKEN");

  const form = new FormData();
  const mimeType = mediaType === "pdf" ? "application/pdf" : "image/png";
  const filename = mediaType === "pdf" ? "receipt.pdf" : "receipt.png";

  form.append("messaging_product", "whatsapp");
  form.append("type", mimeType);
  form.append("file", new Blob([buffer], { type: mimeType }), filename);

  const response = await fetch(
    `https://graph.facebook.com/v23.0/${phoneNumberId}/media`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
    },
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.id) {
    throw new Error(data?.error?.message || "Failed to upload WhatsApp media");
  }

  return data.id as string;
}

async function sendMediaMessage(
  to: string,
  mediaId: string,
  invoiceNumber: string,
  mediaType: ReceiptMediaType,
  caption?: string,
) {
  const phoneNumberId = getRequiredEnv("WHATSAPP_PHONE_NUMBER_ID");
  const accessToken = getRequiredEnv("WHATSAPP_ACCESS_TOKEN");

  const payload =
    mediaType === "pdf"
      ? {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "document",
          document: {
            id: mediaId,
            filename: `receipt-${invoiceNumber}.pdf`,
            ...(caption?.trim()
              ? { caption: caption.trim().slice(0, 1024) }
              : {}),
          },
        }
      : {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "image",
          image: {
            id: mediaId,
            ...(caption?.trim()
              ? { caption: caption.trim().slice(0, 1024) }
              : {}),
          },
        };

  const response = await fetch(
    `https://graph.facebook.com/v23.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      data?.error?.message || "Failed to send WhatsApp media message",
    );
  }

  return data;
}

async function sendTextMessage(to: string, message: string) {
  const phoneNumberId = getRequiredEnv("WHATSAPP_PHONE_NUMBER_ID");
  const accessToken = getRequiredEnv("WHATSAPP_ACCESS_TOKEN");

  const response = await fetch(
    `https://graph.facebook.com/v23.0/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: {
          preview_url: false,
          body: message,
        },
      }),
    },
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      data?.error?.message || "Failed to send WhatsApp text message",
    );
  }

  return data;
}

export async function sendWhatsAppReceipt({
  to,
  invoiceNumber,
  message,
  mediaType,
  fileBuffer,
}: SendWhatsAppReceiptArgs) {
  const normalizedPhone = normalizeWhatsAppPhone(to);
  const mediaId = await uploadMedia(fileBuffer, mediaType);
  const cleanMessage = message?.trim() || "";
  const mediaResult = await sendMediaMessage(
    normalizedPhone,
    mediaId,
    invoiceNumber,
    mediaType,
    cleanMessage,
  );

  // The message is now attached as the WhatsApp media caption so the receipt and message stay together.
  // No separate text is sent unless a provider later rejects captions for a specific media type.
  const textResult: any = null;

  return {
    ok: true,
    mediaType,
    to: normalizedPhone,
    mediaId,
    mediaResult,
    textResult,
  };
}
