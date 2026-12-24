//! .NET programs.

use std::path::Path;

use super::project::read_json;
use super::{split_options, Launch, Runtime};
use crate::program::Program;

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    let assembly = if program.runs("dotnet") {
        program.resolve(hosted(program.args())?)?
    } else {
        program.exe.clone()?
    };
    loads_aspnet(&assembly).then(|| {
        let launch = Launch::Entry(Some("ASP.NET"), assembly);
        (Runtime::Dotnet, launch)
    })
}

/// The program in `dotnet app.dll` and `dotnet exec app.dll`.
fn hosted<'a>(args: &[&'a str]) -> Option<&'a str> {
    let args = match args {
        ["exec", args @ ..] => args,
        args => args,
    };
    let valued = [
        "--additionalprobingpath",
        "--additional-deps",
        "--depsfile",
        "--runtimeconfig",
        "--fx-version",
        "--roll-forward",
    ];
    let &app = split_options(args, &valued, &[]).1.first()?;
    app.to_ascii_lowercase().ends_with(".dll").then_some(app)
}

/// `Shop.Api.dll` and the `Shop.Api` program both sit beside
/// `Shop.Api.runtimeconfig.json`, which lists the frameworks they load.
fn loads_aspnet(assembly: &Path) -> bool {
    let Some(name) = assembly.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    let name = [".dll", ".exe", ".DLL", ".EXE"]
        .iter()
        .find_map(|end| name.strip_suffix(end))
        .unwrap_or(name);
    let config = assembly.with_file_name(format!("{name}.runtimeconfig.json"));
    let Some(config) = read_json(&config) else {
        return false;
    };
    let options = &config["runtimeOptions"];
    let mut frameworks = ["frameworks", "includedFrameworks"]
        .into_iter()
        .filter_map(|list| options[list].as_array())
        .flatten()
        .chain([&options["framework"]]);
    frameworks.any(|framework| framework["name"] == "Microsoft.AspNetCore.App")
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::{probe_program, Fixture};

    #[test]
    fn a_program_that_loads_the_web_framework_is_aspnet() {
        let root = Fixture::new();
        let runtime = |frameworks: &str| format!(r#"{{"runtimeOptions":{{{frameworks}}}}}"#);
        let web = r#""frameworks":[{"name":"Microsoft.NETCore.App"},{"name":"Microsoft.AspNetCore.App"}]"#;
        let console = r#""framework":{"name":"Microsoft.NETCore.App"}"#;
        root.file("src/Shop.Api/Shop.Api.csproj", "");
        for (assembly, frameworks) in [("Shop.Api", web), ("Worker", console)] {
            let output = format!("src/{assembly}/bin/Debug/net9.0/{assembly}");
            root.file(&output, "");
            root.file(&format!("{output}.dll"), "");
            root.file(
                &format!("{output}.runtimeconfig.json"),
                &runtime(frameworks),
            );
        }
        let api = "src/Shop.Api/bin/Debug/net9.0/Shop.Api";
        let worker = "src/Worker/bin/Debug/net9.0/Worker";
        for (command, label) in [
            (format!("dotnet {api}.dll --urls http://x"), Some("ASP.NET")),
            (
                format!("dotnet exec --roll-forward Major {api}.dll"),
                Some("ASP.NET"),
            ),
            (format!("dotnet {worker}.dll {api}.dll"), None),
            ("dotnet run".into(), None),
        ] {
            assert_eq!(root.label(&command), label, "{command}");
        }
        for (program, label, project) in [
            (api, Some("ASP.NET"), Some("Shop.Api")),
            (worker, None, None),
        ] {
            let service = probe_program(
                "program",
                Some(&root.0.join(program)),
                &[program],
                Some(&root.0),
            );
            assert_eq!(service.framework, label, "{program}");
            assert_eq!(service.project.as_deref(), project);
        }
    }
}
