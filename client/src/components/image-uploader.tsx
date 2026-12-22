import React, { useRef, useState } from "react";
import { Upload, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface ImageUploaderProps {
  value?: string;
  onChange: (url: string) => void;
  productId?: string | number;
}

export function ImageUploader({ value, onChange, productId }: ImageUploaderProps) {
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({
        variant: "destructive",
        title: "Invalid file type",
        description: "Please select an image file",
      });
      e.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        variant: "destructive",
        title: "File too large",
        description: "Image must be less than 5MB",
      });
      e.target.value = "";
      return;
    }

    setIsUploading(true);

    try {
      // 1) Ask server for uploadURL
      const uploadRes = await apiRequest("POST", "/api/objects/upload", {
        contentType: file.type,
      });
      if (!uploadRes.ok) throw new Error("Failed to get upload URL");

      const { uploadURL } = await uploadRes.json();
      if (!uploadURL) throw new Error("uploadURL missing from server response");

      // 2) Upload file to that URL (must include credentials because your PUT route uses requireAuth)
      const putRes = await fetch(uploadURL, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
        credentials: "include",
      });

      if (!putRes.ok) {
        const text = await putRes.text().catch(() => "");
        throw new Error(`Upload failed (${putRes.status}) ${text}`);
      }

      // 3) Your server returns JSON like: { url: "/objects/uploads/xxxx.png" }
      let finalUrl = uploadURL;
      const putJson = await putRes.json().catch(() => null);
      if (putJson?.url) finalUrl = putJson.url;

      // 4) Save image URL/path to product in DB
      if (productId) {
        const saveRes = await apiRequest("PUT", `/api/products/${productId}/image`, {
          imageURL: finalUrl,
        });
        if (!saveRes.ok) throw new Error("Failed to save product image");
      }

      // 5) Update UI
      onChange(finalUrl);
      toast({ title: "Image uploaded successfully" });
    } catch (error: any) {
      console.error("Upload error:", error);
      toast({
        variant: "destructive",
        title: "Upload failed",
        description: error?.message || "Please try again",
      });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-3">
      {value ? (
        <div className="relative w-32 h-32 rounded-lg border overflow-hidden bg-muted group">
          <img
            src={value}
            alt="Product preview"
            className="w-full h-full object-cover"
            onError={(e) => {
              // if broken image path, hide it
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
          <Button
            type="button"
            variant="destructive"
            size="icon"
            className="absolute top-1 right-1 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
            onClick={() => onChange("")}
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
          disabled={isUploading}
        />

        <Button
          type="button"
          variant="outline"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          data-testid="button-upload-image"
        >
          {isUploading ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Uploading...
            </>
          ) : (
            <>
              <Upload className="h-4 w-4 mr-2" />
              {value ? "Change Image" : "Upload Image"}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
