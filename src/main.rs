use std::env;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;

const INDEX: &[u8] = include_bytes!("../static/index.html");
const STYLES: &[u8] = include_bytes!("../static/styles.css");
const APP: &[u8] = include_bytes!("../static/app.js");
const FAVICON: &[u8] = include_bytes!("../static/favicon.svg");

fn main() -> std::io::Result<()> {
    let port = env::var("PORT").unwrap_or_else(|_| "8080".to_owned());
    let address = format!("127.0.0.1:{port}");
    let listener = TcpListener::bind(&address)?;

    println!("  ⬢  HEXcel is humming at http://{address}");
    println!("     Press Ctrl+C to return to rectangular thinking.");

    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                thread::spawn(|| {
                    if let Err(error) = handle_connection(stream) {
                        eprintln!("A bee dropped a packet: {error}");
                    }
                });
            }
            Err(error) => eprintln!("Could not accept connection: {error}"),
        }
    }

    Ok(())
}

fn handle_connection(mut stream: TcpStream) -> std::io::Result<()> {
    let mut request = [0_u8; 2048];
    let bytes_read = stream.read(&mut request)?;
    let request = String::from_utf8_lossy(&request[..bytes_read]);
    let request_line = request.lines().next().unwrap_or_default();
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let path = parts.next().unwrap_or("/");

    if method != "GET" && method != "HEAD" {
        return write_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain; charset=utf-8",
            b"HEXcel only knows how to GET down.",
            method == "HEAD",
        );
    }

    let (status, content_type, body) = route(path);
    write_response(&mut stream, status, content_type, body, method == "HEAD")
}

fn route(path: &str) -> (&'static str, &'static str, &'static [u8]) {
    match path.split('?').next().unwrap_or(path) {
        "/" | "/index.html" => ("200 OK", "text/html; charset=utf-8", INDEX),
        "/styles.css" => ("200 OK", "text/css; charset=utf-8", STYLES),
        "/app.js" => ("200 OK", "application/javascript; charset=utf-8", APP),
        "/favicon.svg" => ("200 OK", "image/svg+xml", FAVICON),
        _ => (
            "404 Not Found",
            "text/plain; charset=utf-8",
            b"This cell is outside the known hive.",
        ),
    }
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) -> std::io::Result<()> {
    let headers = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nConnection: close\r\nX-Powered-By: Bees\r\n\r\n",
        body.len()
    );
    stream.write_all(headers.as_bytes())?;
    if !head_only {
        stream.write_all(body)?;
    }
    stream.flush()
}

#[cfg(test)]
mod tests {
    use super::route;

    #[test]
    fn serves_the_hive() {
        let (status, content_type, body) = route("/");
        assert_eq!(status, "200 OK");
        assert_eq!(content_type, "text/html; charset=utf-8");
        assert!(!body.is_empty());
    }

    #[test]
    fn rejects_unknown_cells() {
        let (status, _, _) = route("/definitely-not-a-cell");
        assert_eq!(status, "404 Not Found");
    }
}
