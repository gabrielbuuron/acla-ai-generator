"use client";

import { useId, useState } from "react";
import {
  creativeFormats,
  creativeTemplate,
  isCreativeFormat,
  openingPatterns,
  type OpeningPattern,
  type CreativeFormat,
  type CreativeDraft,
  type CreativeDuration,
} from "@/lib/creative-scripts";
import { save } from "./actions";
import { SubmitButton } from "./submit-button";

type ProductOption = { id: string; name: string };
type CampaignOption = {
  id: string;
  product_id: string;
  title: string;
  country_code: string;
};
type Options = { products: ProductOption[]; campaigns: CampaignOption[] };

export function CreativeProductFields({
  products,
  campaigns,
  productId,
  campaignId,
  onProductChange,
}: Options & {
  productId?: string;
  campaignId?: string;
  onProductChange?: (id: string) => void;
}) {
  const [selectedProduct, setSelectedProduct] = useState(productId ?? "");
  const [selectedCampaign, setSelectedCampaign] = useState(campaignId ?? "");
  const availableCampaigns = campaigns.filter(
    (campaign) => campaign.product_id === selectedProduct,
  );

  return (
    <>
      <label>
        Produto
        <select
          name="product_id"
          required
          value={selectedProduct}
          onChange={(event) => {
            const id = event.target.value;
            setSelectedProduct(id);
            setSelectedCampaign("");
            onProductChange?.(id);
          }}
        >
          <option value="" disabled>
            Selecione um produto
          </option>
          {products.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Campanha (opcional)
        <select
          name="campaign_id"
          value={selectedCampaign}
          disabled={!selectedProduct}
          onChange={(event) => setSelectedCampaign(event.target.value)}
        >
          <option value="">Sem campanha</option>
          {availableCampaigns.map((campaign) => (
            <option key={campaign.id} value={campaign.id}>
              {campaign.title} · {campaign.country_code}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

export function CreativeForm({
  products,
  campaigns,
  draft,
}: Options & { draft?: CreativeDraft }) {
  const referenceHintId = useId();
  const [pattern, setPattern] = useState<OpeningPattern>("action");
  const [productId, setProductId] = useState(draft?.product_id ?? "");
  const [format, setFormat] = useState<CreativeFormat>(
    draft?.format ?? "unboxing",
  );
  const [duration, setDuration] = useState<CreativeDuration>(
    draft?.duration_seconds ?? 15,
  );
  const [hookA, setHookA] = useState(draft?.hook_a ?? "");
  const [hookB, setHookB] = useState(draft?.hook_b ?? "");
  const [script, setScript] = useState(draft?.script ?? "");
  const [message, setMessage] = useState("");
  const product = products.find((item) => item.id === productId);

  function fillTemplate() {
    if (!product) return;
    const template = creativeTemplate(format, product.name, duration, pattern);
    setHookA((previous) => (previous.trim() ? previous : template.hook_a));
    setHookB((previous) => (previous.trim() ? previous : template.hook_b));
    setScript((previous) => (previous.trim() ? previous : template.script));
    setMessage("Os campos vazios foram preenchidos com o roteiro base.");
  }

  return (
    <form action={save.bind(null, "creative_drafts")} className="form-grid">
      {draft && <input type="hidden" name="id" value={draft.id} />}
      <CreativeProductFields
        products={products}
        campaigns={campaigns}
        productId={productId}
        campaignId={draft?.campaign_id ?? undefined}
        onProductChange={setProductId}
      />
      <label>
        Formato
        <select
          name="format"
          value={format}
          onChange={(event) => {
            const selected = event.target.value;
            if (isCreativeFormat(selected)) setFormat(selected);
          }}
        >
          {Object.entries(creativeFormats).map(([value, item]) => (
            <option key={value} value={value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Duração
        <select
          name="duration_seconds"
          value={duration}
          onChange={(event) =>
            setDuration(event.target.value === "30" ? 30 : 15)
          }
        >
          <option value="15">15 segundos</option>
          <option value="30">30 segundos</option>
        </select>
      </label>
      <p className="creative-help">{creativeFormats[format].hint}</p>
      <label>
        Vídeo de referência (opcional)
        <input
          name="reference_url"
          type="url"
          maxLength={2048}
          defaultValue={draft?.reference_url ?? ""}
          placeholder="https://"
          aria-describedby={referenceHintId}
        />
      </label>
      <p className="creative-help" id={referenceHintId}>
        Escolha um vídeo de alto desempenho do seu nicho no{" "}
        <a
          className="text-link"
          href="https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/pt"
          target="_blank"
          rel="noreferrer"
        >
          TikTok Creative Center
        </a>
        . Observe a primeira imagem, o texto e o primeiro corte. Adapte o que
        chamou atenção ao seu produto.
      </p>
      <label>
        Padrão de abertura
        <select
          value={pattern}
          onChange={(event) => {
            const selected = event.target.value;
            if (Object.hasOwn(openingPatterns, selected))
              setPattern(selected as OpeningPattern);
          }}
        >
          {Object.entries(openingPatterns).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div>
        <button
          type="button"
          className="secondary"
          disabled={
            !product || Boolean(hookA.trim() && hookB.trim() && script.trim())
          }
          onClick={fillTemplate}
        >
          Preencher campos vazios
        </button>
        <span className="sr-only" role="status">
          {message}
        </span>
      </div>
      <p className="creative-help">
        Primeiros 3 segundos: mostre a ação desde o primeiro quadro. Para
        comparar A e B, mantenha as cenas seguintes iguais.
      </p>
      <label>
        Abertura A
        <input
          name="hook_a"
          required
          maxLength={280}
          value={hookA}
          onChange={(event) => setHookA(event.target.value)}
        />
      </label>
      <label>
        Abertura B
        <input
          name="hook_b"
          required
          maxLength={280}
          value={hookB}
          onChange={(event) => setHookB(event.target.value)}
        />
      </label>
      <label>
        Cenas, narração e CTA
        <textarea
          name="script"
          required
          maxLength={6000}
          rows={7}
          value={script}
          onChange={(event) => setScript(event.target.value)}
        />
      </label>
      <div className="form-actions">
        <SubmitButton
          className="secondary"
          name="operation"
          value="draft"
          pendingText="Salvando…"
          disabled={!product}
        >
          Salvar rascunho
        </SubmitButton>
        <SubmitButton
          className="primary"
          name="operation"
          value="review"
          pendingText="Enviando…"
          disabled={!product}
        >
          Enviar para revisão
        </SubmitButton>
      </div>
    </form>
  );
}
