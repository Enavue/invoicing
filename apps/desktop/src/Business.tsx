import "./management.css";
import { Keys } from "./Keys";
import { Accounts, Activity, useLocal } from "./Accounts";
import {
  Palette,
  ReceiptText,
  Users,
  History,
  DatabaseBackup,
  KeyRound,
  Pencil,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, ArrowRight, ShieldCheck } from "lucide-react";
import {
  currencies,
  details,
  save,
  key,
  type Details,
  type Profile,
} from "./workspace";
import { usePlan } from "./License";
import { Recovery } from "./Recovery";
import { connected } from "./transport";
import { defaults, message, type Preferences } from "./sales";

async function logo(file: File) {
  if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 2_000_000)
    throw Error();
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 320 / image.width, 140 / image.height);
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error();
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL("image/png");
}
export function Business({
  onRestored,
  profile,
  onDirty,
}: {
  onRestored: (notice: string) => void;
  profile: Profile | null;
  onDirty: (b: boolean) => void;
}) {
  const { paid } = usePlan();
  const navigate = useNavigate(),
    cache = useQueryClient();
  const [recover, show] = useState(false);
  const [step, setStep] = useState(profile ? -1 : 0);
  const owner = useLocal().role === "Owner";
  const [extra, setExtra] = useState<Preferences>({
    ...defaults,
    ...profile?.settings,
  });
  const [logoError, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<Details>({
    resolver: zodResolver(details),
    defaultValues: {
      name: profile?.name ?? "",
      currency: profile?.currency ?? "PKR",
    },
  });
  const changed =
    isDirty ||
    JSON.stringify(extra) !==
      JSON.stringify({ ...defaults, ...profile?.settings });
  useEffect(() => {
    onDirty(changed);
    return () => onDirty(false);
  }, [changed, onDirty]);
  const mutation = useMutation({
    mutationFn: save,
    onSuccess: (data) => {
      reset({ name: data.name, currency: data.currency });
      cache.setQueryData(key, data);
      cache.removeQueries({ queryKey: ["ledger"] });
      onDirty(false);
      if (!profile) navigate("/dashboard");
    },
  });
  function field(
    k: keyof Preferences,
    label: string,
    type = "text",
    options?: string[],
  ) {
    const prop = {
      value: extra[k],
      name: k,
      onChange: (
        e: React.ChangeEvent<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >,
      ) => setExtra({ ...extra, [k]: e.target.value }),
    };
    return (
      <label>
        {label}
        {options ? (
          <select {...prop}>
            {options.map((s, i) => (
              <option key={s} value={k === "year" ? String(i + 1) : s}>
                {s}
              </option>
            ))}
          </select>
        ) : type === "area" ? (
          <textarea {...prop} />
        ) : (
          <input
            {...prop}
            type={type}
            required={["start", "tax", "prefix", "taxLabel"].includes(k)}
          />
        )}
      </label>
    );
  }
  const steps = ["Business profile", "Contact & branding", "Invoice defaults"];

  const links = [
    ["Business details", "Name and reporting currency", Pencil],
    ["Contact & branding", "Address, logo and printing", Palette],
    ["Invoice defaults", "Tax, numbering and terms", ReceiptText],
    ["Local accounts", "Users, roles and access", Users],
    ["Activity history", "Sign-ins and workspace changes", History],
    ["Backup & restore", "Encrypted copies and schedules", DatabaseBackup],
    ["Password & recovery", "Owner password and encryption key", KeyRound],
  ] as const;
  if (profile && step === -1)
    return (
      <section className="manage">
        <div className="biz-head">
          <div className="biz-logo">
            {extra.logo ? (
              <img src={extra.logo} alt="Business logo" />
            ) : (
              <Building2 size={28} />
            )}
          </div>
          <div>
            <small>BUSINESS OVERVIEW</small>
            <h2>{profile.name}</h2>
            <span>
              {extra.email || "No contact email"}
              {extra.phone && " · " + extra.phone}
            </span>
          </div>
          <button onClick={() => setStep(0)}>
            <Pencil size={16} />
            Edit details
          </button>
        </div>
        <dl>
          {[
            ["Currency", profile.currency],
            ["Default tax", extra.taxLabel + " · " + extra.tax + "%"],
            ["Invoice prefix", extra.prefix],
            ["Template", extra.template],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <h2>Manage business</h2>
        <div className="biz-links">
          {links.map(([label, detail, Icon], i) =>
            !owner && [3, 5, 6].includes(i) ? null : (
              <button key={label} aria-label={label} onClick={() => setStep(i)}>
                <Icon size={21} />
                <span>
                  <strong>{label}</strong>
                  <small>{detail}</small>
                </span>
                <ArrowRight size={16} />
              </button>
            ),
          )}
        </div>
      </section>
    );
  return (
    <>
      {profile && (
        <button
          className="biz-back"
          onClick={() => {
            if (!changed || confirm("Discard unsaved changes?")) {
              reset();
              setExtra({ ...defaults, ...profile.settings });
              setError("");
              mutation.reset();
              setStep(-1);
            }
          }}
        >
          ← Business overview
        </button>
      )}
      {step === 3 && owner && <Accounts />}
      {step === 4 && <Activity />}
      {step === 6 && owner && <Keys />}
      {step < 3 && (
        <section className={"setup " + (step || profile ? "wide" : "")}>
          <form
            onSubmit={handleSubmit((values) => {
              if (step < 2 && !profile) {
                setStep(step + 1);
                return;
              }
              mutation.mutate({
                ...values,
                revision: profile?.revision ?? 0,
                settings: extra,
              });
            })}
          >
            {!profile && (
              <div className="eyebrow">
                <Building2 size={16} />
                Step {step + 1} of 3
              </div>
            )}
            <h2>{!profile && !step ? "Welcome to Enavue" : steps[step]}</h2>
            {!step && (
              <>
                {!profile && <p>Configure your local invoicing workspace.</p>}
                <label>
                  Business name
                  <input
                    {...register("name")}
                    placeholder="e.g. Atlas Studio"
                    aria-invalid={!!errors.name}
                  />
                </label>
                {errors.name && (
                  <small role="alert">{errors.name.message}</small>
                )}
                <label>
                  Default currency
                  <select {...register("currency")}>
                    {Object.entries(currencies).map(([code, name]) => (
                      <option key={code} value={code}>
                        {code} — {name}
                      </option>
                    ))}
                  </select>
                </label>
                <small className="hint">
                  Currency locks after the first item or document.
                </small>
              </>
            )}
            {step === 1 && (
              <div className="fields">
                {field("email", "Email", "email")}
                {field("phone", "Phone")}
                {field("address", "Business address", "area")}
                {field("taxId", "Tax registration number")}
                {field(
                  "template",
                  "Document template",
                  "text",
                  !paid
                    ? [...new Set(["Modern", extra.template])]
                    : ["Modern", "Classic", "Minimal", "Corporate"],
                )}
                {field("accent", "Brand color", "color")}
                {field("spacing", "A4 print spacing", "text", [
                  "Standard",
                  "Compact",
                ])}
                {field("ink", "Print colors", "text", ["Color", "Monochrome"])}
                <p className="hint">
                  Defaults apply to new or resaved drafts. Try other layouts in
                  the document preview before printing.
                </p>
                <label>
                  Logo · PNG or JPEG, up to 2 MB
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    disabled={loading}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setLoading(true);
                      setError("");
                      try {
                        const value = await logo(f);
                        setExtra((prev) => ({ ...prev, logo: value }));
                      } catch {
                        setError("Choose a valid PNG or JPEG under 2 MB.");
                      } finally {
                        setLoading(false);
                      }
                    }}
                  />
                </label>
                {extra.logo && (
                  <div>
                    <img
                      className="logo"
                      src={extra.logo}
                      alt="Business logo"
                    />
                    <button
                      type="button"
                      onClick={() => setExtra({ ...extra, logo: "" })}
                    >
                      Remove logo
                    </button>
                  </div>
                )}
                {logoError && <small role="alert">{logoError}</small>}
              </div>
            )}
            {step === 2 && (
              <div className="fields">
                {field("prefix", "Invoice prefix")}
                {field("start", "Starting number (minimum)")}
                {field("taxLabel", "Tax label")}
                {field("tax", "Default tax %")}
                {field("format", "Date format", "text", [
                  "DD/MM/YYYY",
                  "MM/DD/YYYY",
                  "YYYY-MM-DD",
                ])}
                {field(
                  "year",
                  "Financial year starts",
                  "text",
                  Array.from({ length: 12 }, (_, m) =>
                    new Date(2026, m, 1).toLocaleString("en", {
                      month: "long",
                    }),
                  ),
                )}
                {field("instructions", "Payment instructions", "area")}
                {field("terms", "Default terms", "area")}
              </div>
            )}
            <div className="steps">
              {!profile && step > 0 && (
                <button type="button" onClick={() => setStep(step - 1)}>
                  Back
                </button>
              )}

              <button
                className="primary"
                disabled={
                  loading ||
                  mutation.isPending ||
                  (!connected && (!!profile || step === 2))
                }
              >
                {mutation.isPending
                  ? "Saving…"
                  : profile
                    ? "Save changes"
                    : step < 2
                      ? "Continue"
                      : "Create workspace"}
                <ArrowRight size={16} />
              </button>
            </div>
            {!connected && (
              <p className="notice">
                Development preview. Open Enavue Browser.exe to work with local
                records.
              </p>
            )}
            {mutation.isError && (
              <small role="alert">
                {String(mutation.error) === "CONFLICT"
                  ? "Another window saved changes. Reopen the app to review them."
                  : message(mutation.error)}
              </small>
            )}
            {mutation.isSuccess && !changed && (
              <p role="status">Saved on this device.</p>
            )}
          </form>
          {!profile && !step && (
            <div className="art">
              <img src="/invoice.svg" alt="" />
              <div>
                <ShieldCheck size={19} />
                <strong>Private by default</strong>
              </div>
              <p>
                Work offline with your data stored locally.
                <br /> No cloud account required.
              </p>
            </div>
          )}
        </section>
      )}
      {connected &&
        owner &&
        (!profile || step === 5) &&
        (profile ? (
          <Recovery onRestored={onRestored} active dirty={changed} />
        ) : (
          <details
            className="tools"
            onToggle={(e) => show(e.currentTarget.open)}
          >
            <summary>Recover a previous workspace</summary>
            {recover && (
              <Recovery
                onRestored={onRestored}
                active={false}
                dirty={changed}
              />
            )}{" "}
          </details>
        ))}
    </>
  );
}
