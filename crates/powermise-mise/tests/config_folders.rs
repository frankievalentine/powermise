//! Adds config folders with the real mise, in a throwaway home folder.
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Output},
};

use powermise_mise::{MiseCommand, find_config_folders};

struct Sandbox(PathBuf);

impl Sandbox {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("powermise-real-mise-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(path.join(".config/mise")).unwrap();
        Self(path)
    }

    /// Every place mise reads or writes is inside the sandbox.
    fn mise(&self, arguments: &[String]) -> Output {
        let home = &self.0;
        Command::new("mise")
            .args(arguments)
            .current_dir(home)
            .stdin(std::process::Stdio::null())
            .env_remove("MISE_YES")
            .env("HOME", home)
            .env("USERPROFILE", home)
            .env("MISE_TILDE_HOME", home)
            .env("MISE_DOTFILES_ROOT", home.join(".dotfiles"))
            .env("MISE_CONFIG_DIR", home.join(".config/mise"))
            .env("MISE_DATA_DIR", home.join("data"))
            .env("MISE_STATE_DIR", home.join("state"))
            .env("MISE_CACHE_DIR", home.join("cache"))
            .env("NO_COLOR", "1")
            .output()
            .unwrap()
    }

    fn add(&self, path: &str) {
        let command = MiseCommand::dotfiles_add(&[path.to_owned()]).unwrap();
        let output = self.mise(command.arguments());
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    fn managed(&self) -> Vec<String> {
        let output = self.mise(&["dotfiles", "status", "--json"].map(str::to_owned));
        let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        json["files"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| {
                assert_eq!(entry["state"], "applied");
                entry["target"].as_str().unwrap().to_owned()
            })
            .collect()
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn is_link(path: &Path) -> bool {
    fs::symlink_metadata(path).unwrap().file_type().is_symlink()
}

#[test]
fn mise_moves_a_folder_and_links_it_back() {
    if Command::new("mise").arg("--version").output().is_err() {
        assert!(std::env::var_os("CI").is_none(), "CI needs mise for this");
        eprintln!("skipped: mise isn't installed");
        return;
    }
    let sandbox = Sandbox::new();
    let home = &sandbox.0;
    let folder = home.join(".config/ghostty");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("config"), "theme = dark").unwrap();

    let found = find_config_folders(home, "~/.dotfiles", &[]);
    assert_eq!(found.len(), 1);
    sandbox.add(&found[0].path);

    assert!(is_link(&folder));
    let moved = home.join(".dotfiles/.config/ghostty/config");
    assert_eq!(fs::read_to_string(&moved).unwrap(), "theme = dark");
    // An edit through the link reaches the dotfiles folder.
    fs::write(folder.join("config"), "theme = light").unwrap();
    assert_eq!(fs::read_to_string(&moved).unwrap(), "theme = light");
    assert!(find_config_folders(home, "~/.dotfiles", &sandbox.managed()).is_empty());

    // Without its entry, it's a link mise doesn't know; adding moves nothing.
    fs::write(home.join(".config/mise/config.toml"), "").unwrap();
    let found = find_config_folders(home, "~/.dotfiles", &sandbox.managed());
    assert!(found.len() == 1 && found[0].linked);
    sandbox.add(&found[0].path);
    assert_eq!(fs::read_to_string(&moved).unwrap(), "theme = light");
    assert_eq!(sandbox.managed().len(), 1);
}
