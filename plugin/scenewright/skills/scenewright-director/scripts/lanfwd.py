# Temporary TCP forward: <lan_ip>:<port> -> 127.0.0.1:<target>
import socket, sys, threading
ip, port, target = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
def pipe(a, b):
    try:
        while (d := a.recv(65536)): b.sendall(d)
    except OSError: pass
    finally:
        for s in (a, b):
            try: s.shutdown(socket.SHUT_RDWR)
            except OSError: pass
srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); srv.bind((ip, port)); srv.listen(32)
while True:
    c, _ = srv.accept()
    try: u = socket.create_connection(('127.0.0.1', target))
    except OSError: c.close(); continue
    for x, y in ((c, u), (u, c)): threading.Thread(target=pipe, args=(x, y), daemon=True).start()
