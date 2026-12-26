import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, fetchAuthorizedAssetBlob } from "../services/api.js";

export function useGenerateShort(getToken, beforeSubmit) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const submission = useRef();
  return useMutation({
    mutationFn: async (body) => {
      const signature = JSON.stringify(body);
      const token = getToken ? await getToken() : undefined;
      await beforeSubmit?.();
      if (signature !== submission.current?.signature) {
        submission.current = { signature, key: crypto.randomUUID() };
      }
      return apiRequest("/api/projects/generate", {
        method: "POST",
        token,
        body,
        headers: { "Idempotency-Key": submission.current.key },
      });
    },
    onError(error) {
      // Keep the key if the network dropped before we received the response.
      if (error.status) submission.current = null;
    },
    onSuccess({ job }) {
      submission.current = null;
      client.invalidateQueries({ queryKey: ["projects"] });
      navigate("/create/" + job.id);
    },
  });
}

export function useAuthorizedObjectUrl(path, getToken) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    let createdUrl = null;
    setError(null);
    setUrl(null);
    (async () => {
      try {
        const token = getToken ? await getToken() : undefined;
        const blob = await fetchAuthorizedAssetBlob(path, { token });
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setUrl(createdUrl);
      } catch (err) {
        if (active) setError(err?.message ?? "Could not load asset.");
      }
    })();
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [path, getToken]);

  return { url, error };
}
