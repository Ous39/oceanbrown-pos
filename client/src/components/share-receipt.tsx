import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Printer,
  MessageCircle,
  Mail,
  Phone,
  Share2,
  Copy,
  Check,
  Loader2,
  ExternalLink,
  Image as ImageIcon,
  FileText,
  Link as LinkIcon,
} from "lucide-react";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface ShareReceiptProps {
  saleId: number;
  invoiceNumber: string;
  customerPhone?: string;
  customerEmail?: string;
  customerName: string;
  isOpen: boolean;
  onClose: () => void;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(",");
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/png";
  const byteString = atob(parts[1]);
  const arrayBuffer = new ArrayBuffer(byteString.length);
  const intArray = new Uint8Array(arrayBuffer);

  for (let i = 0; i < byteString.length; i += 1) {
    intArray[i] = byteString.charCodeAt(i);
  }

  return new Blob([arrayBuffer], { type: mime });
}

function sanitizeFileName(value: string): string {
  return (
    value
      .replace(/[^a-z0-9-_]/gi, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "receipt"
  );
}

function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  // Default Gambian local numbers to +220 for WhatsApp links.
  if (digits.length === 7) return `220${digits}`;
  return digits;
}

async function waitForElementImages(element: HTMLElement): Promise<void> {
  const images = Array.from(element.querySelectorAll("img"));
  await Promise.all(
    images.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
    }),
  );
}

export function ShareReceiptDialog({
  saleId,
  invoiceNumber,
  customerPhone,
  customerEmail,
  customerName,
  isOpen,
  onClose,
}: ShareReceiptProps) {
  const { toast } = useToast();

  const defaultMessage = useMemo(
    () =>
      `Hello ${customerName || "Customer"}, thank you for your purchase. Here is your receipt for invoice ${invoiceNumber}.`,
    [customerName, invoiceNumber],
  );

  const [emailTo, setEmailTo] = useState(customerEmail || "");
  const [smsTo, setSmsTo] = useState(customerPhone || "");
  const [whatsappPhone, setWhatsappPhone] = useState(customerPhone || "");
  const [whatsAppMessage, setWhatsAppMessage] = useState(defaultMessage);
  const [copied, setCopied] = useState(false);
  const [secureReceiptUrl, setSecureReceiptUrl] = useState("");
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEmailTo(customerEmail || "");
    setSmsTo(customerPhone || "");
    setWhatsappPhone(customerPhone || "");
    setWhatsAppMessage(defaultMessage);
    setCopied(false);
    setSecureReceiptUrl("");
  }, [customerEmail, customerPhone, defaultMessage, isOpen]);

  const receiptPrintUrl = `/api/sales/${saleId}/receipt/print`;
  const receiptExportUrl = `/api/sales/${saleId}/receipt/print?hidePrint=1`;
  const safeInvoiceNumber = sanitizeFileName(invoiceNumber);
  const cleanedWhatsAppPhone = useMemo(
    () => normalizePhone(whatsappPhone),
    [whatsappPhone],
  );
  const shareMessage = (whatsAppMessage.trim() || defaultMessage).trim();

  const getSecureReceiptUrl = async (): Promise<string> => {
    if (secureReceiptUrl) return secureReceiptUrl;

    const res = await apiRequest(
      "POST",
      `/api/sales/${saleId}/receipt/share-link`,
      {},
    );
    const data = await res.json();
    if (!data?.link) {
      throw new Error("Failed to create a secure receipt link.");
    }

    setSecureReceiptUrl(data.link);
    return data.link;
  };

  const fetchReceiptHtml = async (): Promise<string> => {
    const response = await fetch(receiptExportUrl, { credentials: "include" });

    if (!response.ok) {
      const message =
        response.status === 401
          ? "Please login again before sharing this receipt."
          : "Failed to load receipt.";
      throw new Error(message);
    }

    return response.text();
  };

  const buildTempReceiptElement = async (): Promise<HTMLDivElement> => {
    const html = await fetchReceiptHtml();
    const documentHtml = new DOMParser().parseFromString(html, "text/html");
    const receiptRoot =
      documentHtml.querySelector("[data-receipt-root]") ||
      documentHtml.querySelector(".receipt-container") ||
      documentHtml.body;

    const container = document.createElement("div");
    container.style.position = "fixed";
    container.style.left = "-10000px";
    container.style.top = "0";
    container.style.width = "460px";
    container.style.maxWidth = "460px";
    container.style.background = "#ffffff";
    container.style.color = "#111827";
    container.style.zIndex = "-1";
    container.className = "receipt-image-export-host";

    const receiptStyles = Array.from(documentHtml.querySelectorAll("style"))
      .map((style) => style.textContent || "")
      .join("\n");

    const style = document.createElement("style");
    style.textContent = `
      ${receiptStyles}
      .receipt-image-export-host {
        font-family: 'Segoe UI', Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
        text-rendering: geometricPrecision;
      }
      .receipt-image-export-host .receipt-container {
        width: 420px !important;
        max-width: 420px !important;
        margin: 0 auto !important;
        padding: 24px !important;
        background: #ffffff !important;
        border: 1px solid #e5e7eb !important;
        border-radius: 18px !important;
        overflow: hidden !important;
        color: #111827 !important;
      }
      .receipt-image-export-host table {
        table-layout: fixed;
      }
    `;

    container.appendChild(style);
    const receiptWrapper = document.createElement("div");
    receiptWrapper.innerHTML = receiptRoot.outerHTML || receiptRoot.innerHTML;
    container.appendChild(receiptWrapper);


    document.body.appendChild(container);
    await waitForElementImages(container);
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    return container;
  };

  const generateReceiptCanvas = async (): Promise<HTMLCanvasElement> => {
    const container = await buildTempReceiptElement();

    try {
      const width = Math.ceil(container.scrollWidth || 460);
      const height = Math.ceil(
        container.scrollHeight ||
          container.getBoundingClientRect().height ||
          900,
      );
      return await html2canvas(container, {
        scale: Math.min(3, Math.max(2, window.devicePixelRatio || 2)),
        useCORS: true,
        allowTaint: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: width,
        windowHeight: height,
        width,
        height,
        scrollX: 0,
        scrollY: 0,
      });
    } finally {
      container.remove();
    }
  };

  const openInNewTab = (url: string) => {
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      toast({
        variant: "destructive",
        title: "Popup blocked",
        description: "Allow popups for this site or use Copy Link instead.",
      });
      return false;
    }
    return true;
  };

  const handlePrint = () => {
    if (openInNewTab(`${receiptPrintUrl}?autoprint=1`)) {
      toast({
        title: "Opening receipt",
        description: "Receipt opened in a new tab for printing.",
      });
    }
  };

  const handleOpenReceipt = () => {
    openInNewTab(receiptPrintUrl);
  };

  const handleDownloadPdf = async () => {
    try {
      setIsGeneratingPdf(true);
      const canvas = await generateReceiptCanvas();
      const imgData = canvas.toDataURL("image/png");

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const usableWidth = pageWidth - margin * 2;
      const imageHeight = (canvas.height * usableWidth) / canvas.width;

      let heightLeft = imageHeight;
      let position = margin;

      pdf.addImage(imgData, "PNG", margin, position, usableWidth, imageHeight);
      heightLeft -= pageHeight - margin * 2;

      while (heightLeft > 0) {
        position = heightLeft - imageHeight + margin;
        pdf.addPage();
        pdf.addImage(
          imgData,
          "PNG",
          margin,
          position,
          usableWidth,
          imageHeight,
        );
        heightLeft -= pageHeight - margin * 2;
      }

      pdf.save(`receipt-${safeInvoiceNumber}.pdf`);
      toast({ title: "PDF downloaded", description: "Receipt saved as PDF." });
    } catch (error: any) {
      console.error("PDF generation error:", error);
      toast({
        variant: "destructive",
        title: "Failed to download PDF",
        description: error?.message,
      });
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const createReceiptImageFile = async (): Promise<{ file: File; imageDataUrl: string }> => {
    const canvas = await generateReceiptCanvas();
    const imageDataUrl = canvas.toDataURL("image/png");
    const imageBlob = dataUrlToBlob(imageDataUrl);
    const file = new File([imageBlob], `receipt-${safeInvoiceNumber}.png`, {
      type: "image/png",
    });
    return { file, imageDataUrl };
  };

  const downloadImageDataUrl = (imageDataUrl: string, fileName: string) => {
    const link = document.createElement("a");
    link.href = imageDataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const downloadImageFromCanvas = async (): Promise<File> => {
    const { file, imageDataUrl } = await createReceiptImageFile();
    downloadImageDataUrl(imageDataUrl, file.name);
    return file;
  };

  const handleDownloadImage = async () => {
    try {
      setIsGeneratingImage(true);
      await downloadImageFromCanvas();
      toast({
        title: "Image downloaded",
        description: "Receipt saved as PNG.",
      });
    } catch (error: any) {
      console.error("Image generation error:", error);
      toast({
        variant: "destructive",
        title: "Failed to download image",
        description: error?.message,
      });
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      const publicUrl = await getSecureReceiptUrl();
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      toast({
        title: "Secure receipt link copied",
        description:
          "This customer-safe link does not expose the internal sale ID.",
      });
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Failed to copy link",
        description: error?.message,
      });
    }
  };

  const handleCopyMessage = async () => {
    try {
      const publicUrl = await getSecureReceiptUrl();
      await navigator.clipboard.writeText(`${shareMessage}
${publicUrl}`);
      toast({
        title: "Message copied",
        description: "Receipt message and secure link copied.",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Failed to copy message",
        description: error?.message,
      });
    }
  };

  const openWhatsAppLink = async () => {
    try {
      const publicUrl = await getSecureReceiptUrl();
      const text = `${shareMessage}
${publicUrl}`;
      const url = cleanedWhatsAppPhone
        ? `https://wa.me/${cleanedWhatsAppPhone}?text=${encodeURIComponent(text)}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;
      openInNewTab(url);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Failed to open WhatsApp",
        description: error?.message,
      });
    }
  };

  const handleWhatsAppAttachment = async () => {
    try {
      setIsGeneratingImage(true);
      const publicUrl = await getSecureReceiptUrl();
      const text = `${shareMessage}\n${publicUrl}`;
      const { file, imageDataUrl } = await createReceiptImageFile();
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      const sharePayload: ShareData = {
        title: `Receipt ${invoiceNumber}`,
        text,
        files: [file],
      };

      if (nav.share && (!nav.canShare || nav.canShare(sharePayload))) {
        await nav.share(sharePayload);
        toast({
          title: "Share opened",
          description:
            "Clean receipt image attached. Message text and secure link are sent separately where WhatsApp supports it.",
        });
        return;
      }

      downloadImageDataUrl(imageDataUrl, file.name);
      await openWhatsAppLink();

      toast({
        title: "Receipt image downloaded",
        description:
          "Your browser cannot attach files automatically. The clean receipt PNG downloaded, and WhatsApp opened with the message and secure link.",
      });
    } catch (error: any) {
      console.error("WhatsApp attachment error:", error);
      toast({
        variant: "destructive",
        title: "Failed to prepare WhatsApp attachment",
        description: error?.message,
      });
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const whatsappMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest(
        "POST",
        `/api/sales/${saleId}/share/whatsapp`,
        {
          to: cleanedWhatsAppPhone || undefined,
          message: shareMessage,
        },
      );
      return res.json();
    },
    onSuccess: (data: any) => {
      if (data?.sent && data?.attached) {
        toast({
          title: "WhatsApp receipt sent",
          description:
            "The receipt image was attached and sent through WhatsApp.",
        });
        return;
      }

      const url = data?.url;
      if (url) {
        openInNewTab(url);
        toast({
          title: "WhatsApp opened",
          description:
            data?.reason ||
            "Receipt message is ready. Use the image button for native attachment on supported phones.",
        });
      } else {
        void openWhatsAppLink();
      }
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "WhatsApp share failed",
        description: error?.message || "Using browser WhatsApp fallback.",
      });
      void openWhatsAppLink();
    },
  });

  const emailMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/sales/${saleId}/share/email`, {
        to: emailTo,
        message: shareMessage,
      });
      return res.json();
    },
    onSuccess: () => toast({ title: "Email request sent" }),
    onError: (error: any) =>
      toast({
        variant: "destructive",
        title: "Email not available",
        description:
          error?.message ||
          "Email integration is not configured. Use PDF/image download instead.",
      }),
  });

  const smsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/sales/${saleId}/share/sms`, {
        to: smsTo,
        message: shareMessage,
      });
      return res.json();
    },
    onSuccess: () => toast({ title: "SMS request sent" }),
    onError: (error: any) =>
      toast({
        variant: "destructive",
        title: "SMS not available",
        description:
          error?.message ||
          "SMS integration is not configured. Use WhatsApp or download the receipt image.",
      }),
  });

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(96vw,980px)] overflow-hidden rounded-2xl border-border bg-background p-0 text-foreground sm:max-w-none">
        <div className="flex items-start justify-between gap-3 border-b border-border/70 bg-muted/30 px-4 py-3 sm:px-5">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Share2 className="h-4 w-4" />
              </span>
              Share receipt
            </DialogTitle>
            <DialogDescription className="max-w-[70vw] truncate text-xs sm:max-w-none">
              Invoice <span className="font-semibold text-foreground">{invoiceNumber}</span> • {customerName || "Customer"}
            </DialogDescription>
          </DialogHeader>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} className="h-8 px-2">
            Close
          </Button>
        </div>

        <div className="grid gap-3 p-3 sm:grid-cols-[1.35fr_.9fr] sm:p-4">
          <div className="space-y-3 rounded-xl border border-border bg-card p-3 text-card-foreground shadow-sm">
            <div className="grid gap-2 sm:grid-cols-[1fr_13rem]">
              <div className="min-w-0 space-y-1">
                <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <MessageCircle className="h-3.5 w-3.5 text-green-500" /> WhatsApp number
                </label>
                <Input
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="2636118 or 2202636118"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  className="h-10 w-full rounded-lg bg-background font-mono text-sm tracking-wide"
                  title={whatsappPhone}
                  data-testid="input-whatsapp-phone"
                />
                <p className="truncate text-[11px] text-muted-foreground">
                  {cleanedWhatsAppPhone ? `Ready for +${cleanedWhatsAppPhone}` : "Use a 7-digit Gambian number or full international number."}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 self-end sm:grid-cols-1">
                <Button
                  type="button"
                  onClick={handleWhatsAppAttachment}
                  disabled={isGeneratingImage}
                  variant="outline"
                  data-testid="button-send-whatsapp"
                  className="h-10 rounded-lg"
                  title="Attach receipt image to WhatsApp where supported"
                >
                  {isGeneratingImage ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImageIcon className="mr-2 h-4 w-4" />}
                  Attach
                </Button>
                <Button
                  type="button"
                  onClick={() => cleanedWhatsAppPhone ? whatsappMutation.mutate() : void openWhatsAppLink()}
                  disabled={whatsappMutation.isPending}
                  data-testid="button-server-whatsapp"
                  className="h-10 rounded-lg"
                >
                  {whatsappMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <MessageCircle className="mr-2 h-4 w-4" />}
                  Send
                </Button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Message text</label>
              <Textarea
                placeholder="Message to send"
                value={whatsAppMessage}
                onChange={(e) => setWhatsAppMessage(e.target.value)}
                className="h-20 min-h-20 resize-none rounded-lg bg-background text-sm leading-relaxed"
                data-testid="textarea-whatsapp-message"
              />
              <p className="text-[11px] text-muted-foreground">
                The receipt image stays clean. The message and secure link are sent as WhatsApp text/caption.
              </p>
            </div>
          </div>

          <div className="grid gap-3">
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-card p-3 shadow-sm">
              <Button variant="outline" size="sm" onClick={handlePrint} data-testid="button-print-receipt" className="h-9">
                <Printer className="mr-1 h-4 w-4" /> Print
              </Button>
              <Button variant="outline" size="sm" onClick={handleOpenReceipt} data-testid="button-open-receipt" className="h-9">
                <ExternalLink className="mr-1 h-4 w-4" /> Open
              </Button>
              <Button variant="outline" size="sm" onClick={handleCopyLink} data-testid="button-copy-link" className="h-9">
                {copied ? <Check className="mr-1 h-4 w-4 text-green-500" /> : <Copy className="mr-1 h-4 w-4" />}
                Link
              </Button>
              <Button variant="outline" size="sm" onClick={handleDownloadPdf} disabled={isGeneratingPdf} data-testid="button-download-pdf" className="h-9">
                {isGeneratingPdf ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileText className="mr-1 h-4 w-4" />}
                PDF
              </Button>
              <Button variant="outline" size="sm" onClick={handleDownloadImage} disabled={isGeneratingImage} data-testid="button-download-image" className="h-9">
                {isGeneratingImage ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ImageIcon className="mr-1 h-4 w-4" />}
                PNG
              </Button>
              <Button variant="outline" size="sm" onClick={handleCopyMessage} data-testid="button-copy-message" className="h-9">
                <LinkIcon className="mr-1 h-4 w-4" /> Text
              </Button>
            </div>

            <div className="grid gap-2 rounded-xl border border-border bg-card p-3 shadow-sm">
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <label className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Mail className="h-3.5 w-3.5 text-blue-500" /> Email
                  </label>
                  <Input
                    type="email"
                    placeholder="customer@email.com"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    className="h-9 min-w-0 rounded-lg bg-background text-sm"
                    title={emailTo}
                    data-testid="input-email-address"
                  />
                </div>
                <Button onClick={() => emailMutation.mutate()} disabled={!emailTo || emailMutation.isPending} data-testid="button-send-email" className="h-9 self-end rounded-lg px-3">
                  {emailMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                </Button>
              </div>

              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <label className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Phone className="h-3.5 w-3.5 text-purple-500" /> SMS
                  </label>
                  <Input
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="Phone number"
                    value={smsTo}
                    onChange={(e) => setSmsTo(e.target.value)}
                    className="h-9 min-w-0 rounded-lg bg-background font-mono text-sm tracking-wide"
                    title={smsTo}
                    data-testid="input-sms-phone"
                  />
                </div>
                <Button onClick={() => smsMutation.mutate()} disabled={!smsTo || smsMutation.isPending} data-testid="button-send-sms" className="h-9 self-end rounded-lg px-3">
                  {smsMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-primary/10 bg-primary/5 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              Secure sharing is active: customer links use protected tokens and do not expose internal sale IDs.
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface ShareReceiptButtonProps {
  saleId: number;
  invoiceNumber: string;
  customerPhone?: string;
  customerEmail?: string;
  customerName: string;
  variant?: "default" | "outline" | "ghost" | "secondary";
  size?: "default" | "sm" | "lg" | "icon";
}

export function ShareReceiptButton({
  saleId,
  invoiceNumber,
  customerPhone,
  customerEmail,
  customerName,
  variant = "outline",
  size = "default",
}: ShareReceiptButtonProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Button
        variant={variant}
        size={size}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsOpen(true);
        }}
        data-testid={`button-share-receipt-${saleId}`}
      >
        <Share2 className={size === "icon" ? "h-4 w-4" : "mr-2 h-4 w-4"} />
        {size !== "icon" && "Share Receipt"}
      </Button>

      <ShareReceiptDialog
        saleId={saleId}
        invoiceNumber={invoiceNumber}
        customerPhone={customerPhone}
        customerEmail={customerEmail}
        customerName={customerName}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
      />
    </>
  );
}
