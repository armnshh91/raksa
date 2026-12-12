-- RAKSA backend local (MySQL 8). Dijalankan automatik oleh server/index.mjs semasa mula.
-- Satu akaun = satu watak: pets.owner ialah PRIMARY KEY. Username & nama pet unik (collation _ci: "Ali" = "ali").
CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  pass_hash VARCHAR(200) NOT NULL,
  verified_at DATETIME NULL,
  username VARCHAR(20) NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pets (
  owner CHAR(36) PRIMARY KEY,
  pet_id CHAR(36) NOT NULL,
  name VARCHAR(12) NOT NULL UNIQUE, -- nama pet: ditetapkan semasa menetas, unik (tanpa beza huruf besar/kecil), tak boleh tukar
  egg VARCHAR(20) NOT NULL,
  species VARCHAR(40) NOT NULL,
  level INT NOT NULL,
  state JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (owner) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS dex (
  owner CHAR(36) NOT NULL,
  species VARCHAR(40) NOT NULL,
  found_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner, species),
  FOREIGN KEY (owner) REFERENCES users(id) ON DELETE CASCADE
);

-- Bandar & chat: laporan (untuk semakan moderator) dan block.
CREATE TABLE IF NOT EXISTS reports (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  reporter CHAR(36) NOT NULL,
  target CHAR(36) NOT NULL,
  context JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status VARCHAR(16) NOT NULL DEFAULT 'open',
  FOREIGN KEY (reporter) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (target) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker CHAR(36) NOT NULL,
  blocked CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocker, blocked),
  FOREIGN KEY (blocker) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (blocked) REFERENCES users(id) ON DELETE CASCADE
)
;

-- Tetapan permainan yang admin boleh ubah (registration_open, town_chat).
CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(40) PRIMARY KEY,
  v VARCHAR(200) NOT NULL
);

-- Kawan: satu baris setiap pasangan. a = yang minta, b = yang diminta. status 'pending' atau 'ok'.
CREATE TABLE IF NOT EXISTS friends (
  a CHAR(36) NOT NULL,
  b CHAR(36) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (a, b),
  KEY friends_b (b),
  FOREIGN KEY (a) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (b) REFERENCES users(id) ON DELETE CASCADE
)
