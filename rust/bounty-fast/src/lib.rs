pub mod core;

#[cfg(not(test))]
mod bindings {
    use napi::bindgen_prelude::{Float64Array, Int32Array, Result, Uint8Array};
    use napi::{Env, JsString};
    use napi_derive::napi;

    use crate::core;

    #[napi(object)]
    pub struct BatchRankResult {
        pub indices: Int32Array,
        pub scores: Int32Array,
        pub amounts: Float64Array,
    }

    #[napi]
    pub fn is_spam(owner: String, repo: String, title: String) -> bool {
        core::is_spam(&owner, &repo, &title)
    }

    #[napi]
    pub fn is_bait_title(title: String) -> bool {
        core::is_bait_title(&title)
    }

    #[napi]
    pub fn title_amount_usd(title: String) -> Option<f64> {
        core::title_amount_usd(&title)
    }

    #[napi]
    pub fn html_to_plain_text(
        html: String,
        collapse_blank_lines: bool,
        decode_entities: bool,
    ) -> String {
        core::html_to_plain_text(&html, collapse_blank_lines, decode_entities)
    }

    #[inline]
    fn strip_napi_nul(slice: &[u16]) -> &[u16] {
        slice.strip_suffix(&[0]).unwrap_or(slice)
    }

    #[napi]
    pub fn escape_html<'e>(env: &'e Env, input: JsString<'e>) -> Result<JsString<'e>> {
        let u16s = input.into_utf16()?;
        let escaped = core::escape_html_utf16(strip_napi_nul(u16s.as_slice()));
        env.create_string_utf16(&escaped)
    }

    #[napi]
    pub fn escape_html_batch<'e>(
        env: &'e Env,
        items: Vec<JsString<'e>>,
    ) -> Result<Vec<JsString<'e>>> {
        let mut out = Vec::with_capacity(items.len());
        for s in items {
            let u16s = s.into_utf16()?;
            let escaped = core::escape_html_utf16(strip_napi_nul(u16s.as_slice()));
            out.push(env.create_string_utf16(&escaped)?);
        }
        Ok(out)
    }

    #[napi]
    pub fn escape_xml(input: JsString<'_>) -> Result<String> {
        let u16s = input.into_utf16()?;
        Ok(core::escape_xml_utf16(strip_napi_nul(u16s.as_slice())))
    }

    #[napi]
    pub fn escape_xml_batch(items: Vec<JsString<'_>>) -> Result<Vec<String>> {
        let mut out = Vec::with_capacity(items.len());
        for s in items {
            let u16s = s.into_utf16()?;
            out.push(core::escape_xml_utf16(strip_napi_nul(u16s.as_slice())));
        }
        Ok(out)
    }

    #[napi]
    pub fn score_bounty(
        source_code: u32,
        amount_usd: f64,
        age_days: f64,
        claim_count: f64,
        open_competing_prs: f64,
        repo_pushed_days_ago: f64,
    ) -> i32 {
        core::score_bounty(
            source_code as u8,
            amount_usd,
            age_days,
            claim_count,
            open_competing_prs,
            repo_pushed_days_ago,
        )
    }

    #[napi]
    #[allow(clippy::too_many_arguments)]
    pub fn dedupe_score_rank_batch(
        keys: Vec<String>,
        source_codes: Uint8Array,
        amounts: Float64Array,
        age_days: Float64Array,
        claim_counts: Float64Array,
        open_prs: Float64Array,
        repo_pushed_days: Float64Array,
        do_dedupe: bool,
        do_rank: bool,
    ) -> BatchRankResult {
        let out = core::dedupe_score_rank_batch(
            &keys,
            source_codes.as_ref(),
            amounts.as_ref(),
            age_days.as_ref(),
            claim_counts.as_ref(),
            open_prs.as_ref(),
            repo_pushed_days.as_ref(),
            do_dedupe,
            do_rank,
        );
        BatchRankResult {
            indices: Int32Array::new(out.indices),
            scores: Int32Array::new(out.scores),
            amounts: Float64Array::new(out.amounts),
        }
    }

    #[napi]
    pub fn filter_spam_batch(
        haystacks: Vec<String>,
        titles: Vec<String>,
        check_bait: bool,
    ) -> Uint8Array {
        Uint8Array::new(core::filter_spam_batch(&haystacks, &titles, check_bait))
    }

    #[napi]
    #[allow(clippy::too_many_arguments)]
    pub fn dedupe_score_rank_packed(
        packed_keys: String,
        source_codes: Uint8Array,
        amounts: Float64Array,
        age_days: Float64Array,
        claim_counts: Float64Array,
        open_prs: Float64Array,
        repo_pushed_days: Float64Array,
        do_dedupe: bool,
        do_rank: bool,
    ) -> BatchRankResult {
        let out = core::dedupe_score_rank_packed(
            &packed_keys,
            source_codes.as_ref(),
            amounts.as_ref(),
            age_days.as_ref(),
            claim_counts.as_ref(),
            open_prs.as_ref(),
            repo_pushed_days.as_ref(),
            do_dedupe,
            do_rank,
        );
        BatchRankResult {
            indices: Int32Array::new(out.indices),
            scores: Int32Array::new(out.scores),
            amounts: Float64Array::new(out.amounts),
        }
    }

    #[napi]
    pub fn filter_spam_packed(packed: String, check_bait: bool) -> Uint8Array {
        Uint8Array::new(core::filter_spam_packed(&packed, check_bait))
    }
}
