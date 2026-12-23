//! Links that leave the app for the system browser.

use crate::sharing::MAIN;

/// The signed-in web library. Fixed, so nothing from a board, a draft or the user can end up in it.
const DOCUMENTS: &str = "/documents";

/// Only plain web pages, and never credentials in the address.
pub fn check(url: &tauri::Url) -> Result<(), String> {
    if matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
    {
        Ok(())
    } else {
        Err("Expected a website URL without credentials".into())
    }
}

fn documents_url() -> tauri::Url {
    format!("{MAIN}{DOCUMENTS}")
        .parse()
        .expect("a fixed address")
}

/// The address the app opens, so it can be copied when no browser opens.
#[tauri::command]
pub fn documents_link() -> String {
    documents_url().into()
}

/// Opens My documents on the production site. It takes no input and sends nothing:
/// the browser's own Cloudflare Access sign-in decides what the person sees.
#[tauri::command]
pub fn open_documents() -> Result<(), String> {
    let url = documents_url();
    check(&url)?;
    open::that_detached(url.as_str()).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn documents_link_is_the_fixed_production_route() {
        let url = documents_url();
        assert_eq!(url.as_str(), "https://jam.victoryfor.dev/documents");
        assert_eq!(documents_link(), "https://jam.victoryfor.dev/documents");
        assert_eq!(url.query(), None);
        assert_eq!(url.fragment(), None);
        assert!(check(&url).is_ok());
    }

    #[test]
    fn documents_link_uses_the_origin_the_app_pairs_with() {
        assert!(documents_url().as_str().starts_with(MAIN));
    }

    #[test]
    fn only_plain_web_pages_pass() {
        for ok in ["https://example.org/a?b=c#d", "http://127.0.0.1:8787/"] {
            assert!(check(&ok.parse().unwrap()).is_ok(), "{ok}");
        }
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "ssh://host/",
            "https://user@example.org/",
            "https://user:secret@example.org/",
        ] {
            assert!(check(&bad.parse().unwrap()).is_err(), "{bad}");
        }
    }
}
