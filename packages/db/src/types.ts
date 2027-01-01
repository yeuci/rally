// Hand-written to match `supabase gen types typescript` output for supabase/migrations (M1 + M2 + M4 social + M3 phase 2
// + coins + progress + moderation + streaks + messages + parties).
// Regenerate against a real project with `pnpm --filter @rally/db gen:types` once one is linked;
// keep this file in that exact shape so the swap is a no-op for consumers.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      achievements: {
        Row: {
          coins: number | null
          created_at: string
          description: string
          game_id: string
          hidden: boolean
          icon: string | null
          id: string
          key: string
          title: string
        }
        Insert: {
          coins?: number | null
          created_at?: string
          description?: string
          game_id: string
          hidden?: boolean
          icon?: string | null
          id?: string
          key: string
          title: string
        }
        Update: {
          coins?: number | null
          created_at?: string
          description?: string
          game_id?: string
          hidden?: boolean
          icon?: string | null
          id?: string
          key?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "achievements_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      activity: {
        Row: {
          actor_id: string
          created_at: string
          game_id: string | null
          id: number
          kind: string
          payload: Json
        }
        Insert: {
          actor_id: string
          created_at?: string
          game_id?: string | null
          id?: number
          kind: string
          payload?: Json
        }
        Update: {
          actor_id?: string
          created_at?: string
          game_id?: string | null
          id?: number
          kind?: string
          payload?: Json
        }
        Relationships: [
          {
            foreignKeyName: "activity_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      banned_words: {
        Row: {
          created_at: string
          word: string
        }
        Insert: {
          created_at?: string
          word: string
        }
        Update: {
          created_at?: string
          word?: string
        }
        Relationships: []
      }
      blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bug_reports: {
        Row: {
          app_version: string | null
          context: Json
          created_at: string
          game_id: string | null
          game_version: string | null
          id: string
          logs: string
          note: string
          os_version: string | null
          platform: string | null
          route: string | null
          screenshot_path: string | null
          user_id: string | null
        }
        Insert: {
          app_version?: string | null
          context?: Json
          created_at?: string
          game_id?: string | null
          game_version?: string | null
          id?: string
          logs?: string
          note?: string
          os_version?: string | null
          platform?: string | null
          route?: string | null
          screenshot_path?: string | null
          user_id?: string | null
        }
        Update: {
          app_version?: string | null
          context?: Json
          created_at?: string
          game_id?: string | null
          game_version?: string | null
          id?: string
          logs?: string
          note?: string
          os_version?: string | null
          platform?: string | null
          route?: string | null
          screenshot_path?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bug_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      challenge_templates: {
        Row: {
          active: boolean
          board_key: string | null
          coins: number
          created_at: string
          game_id: string | null
          key: string
          kind: string
          target: number
          tier: number
          title: string
          updated_at: string
          xp: number
        }
        Insert: {
          active?: boolean
          board_key?: string | null
          coins?: number
          created_at?: string
          game_id?: string | null
          key: string
          kind: string
          target: number
          tier: number
          title: string
          updated_at?: string
          xp?: number
        }
        Update: {
          active?: boolean
          board_key?: string | null
          coins?: number
          created_at?: string
          game_id?: string | null
          key?: string
          kind?: string
          target?: number
          tier?: number
          title?: string
          updated_at?: string
          xp?: number
        }
        Relationships: []
      }
      coin_ledger: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          game_id: string | null
          id: number
          note: string | null
          reason: string
          ref: string
          user_id: string
        }
        Insert: {
          amount: number
          balance_after: number
          created_at?: string
          game_id?: string | null
          id?: number
          note?: string | null
          reason: string
          ref: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          game_id?: string | null
          id?: number
          note?: string | null
          reason?: string
          ref?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_ledger_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coin_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_rules: {
        Row: {
          description: string
          key: string
          updated_at: string
          value: number
        }
        Insert: {
          description?: string
          key: string
          updated_at?: string
          value: number
        }
        Update: {
          description?: string
          key?: string
          updated_at?: string
          value?: number
        }
        Relationships: []
      }
      conversation_members: {
        Row: {
          conversation_id: string
          joined_at: string
          last_read_at: string
          muted: boolean
          user_id: string
        }
        Insert: {
          conversation_id: string
          joined_at?: string
          last_read_at?: string
          muted?: boolean
          user_id: string
        }
        Update: {
          conversation_id?: string
          joined_at?: string
          last_read_at?: string
          muted?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_members_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          created_at: string
          id: string
          kind: string
          last_message_at: string | null
          party_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          kind: string
          last_message_at?: string | null
          party_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          last_message_at?: string | null
          party_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_challenges: {
        Row: {
          board_key: string | null
          claimed_at: string | null
          coins: number
          completed_at: string | null
          created_at: string
          day: string
          game_id: string | null
          id: string
          kind: string
          progress: number
          refs: string[]
          slot: number
          target: number
          template_key: string
          tier: number
          title: string
          updated_at: string
          user_id: string
          xp: number
        }
        Insert: {
          board_key?: string | null
          claimed_at?: string | null
          coins: number
          completed_at?: string | null
          created_at?: string
          day: string
          game_id?: string | null
          id?: string
          kind: string
          progress?: number
          refs?: string[]
          slot: number
          target: number
          template_key: string
          tier: number
          title: string
          updated_at?: string
          user_id: string
          xp: number
        }
        Update: {
          board_key?: string | null
          claimed_at?: string | null
          coins?: number
          completed_at?: string | null
          created_at?: string
          day?: string
          game_id?: string | null
          id?: string
          kind?: string
          progress?: number
          refs?: string[]
          slot?: number
          target?: number
          template_key?: string
          tier?: number
          title?: string
          updated_at?: string
          user_id?: string
          xp?: number
        }
        Relationships: [
          {
            foreignKeyName: "daily_challenges_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      default_avatars: {
        Row: {
          path: string
          sort: number
        }
        Insert: {
          path: string
          sort: number
        }
        Update: {
          path?: string
          sort?: number
        }
        Relationships: []
      }
      dm_pairs: {
        Row: {
          conversation_id: string
          user_a: string
          user_b: string
        }
        Insert: {
          conversation_id: string
          user_a: string
          user_b: string
        }
        Update: {
          conversation_id?: string
          user_a?: string
          user_b?: string
        }
        Relationships: [
          {
            foreignKeyName: "dm_pairs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_pairs_user_a_fkey"
            columns: ["user_a"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_pairs_user_b_fkey"
            columns: ["user_b"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      equipped_items: {
        Row: {
          equipped_at: string
          item_id: string
          kind: string
          user_id: string
        }
        Insert: {
          equipped_at?: string
          item_id: string
          kind: string
          user_id: string
        }
        Update: {
          equipped_at?: string
          item_id?: string
          kind?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipped_items_kind_fkey"
            columns: ["item_id", "kind"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id", "kind"]
          },
          {
            foreignKeyName: "equipped_items_owned"
            columns: ["user_id", "item_id"]
            isOneToOne: false
            referencedRelation: "user_items"
            referencedColumns: ["user_id", "item_id"]
          },
          {
            foreignKeyName: "equipped_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      favorites: {
        Row: {
          created_at: string
          game_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          game_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          game_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      friendships: {
        Row: {
          accepted_at: string | null
          created_at: string
          friend_id: string
          status: Database["public"]["Enums"]["friendship_status"]
          user_id: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          friend_id: string
          status?: Database["public"]["Enums"]["friendship_status"]
          user_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          friend_id?: string
          status?: Database["public"]["Enums"]["friendship_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "friendships_friend_id_fkey"
            columns: ["friend_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_consents: {
        Row: {
          game_id: string
          granted_at: string
          user_id: string
        }
        Insert: {
          game_id: string
          granted_at?: string
          user_id: string
        }
        Update: {
          game_id?: string
          granted_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_consents_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_consents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_rooms: {
        Row: {
          clients: number
          code: string | null
          created_at: string
          game_id: string
          locked: boolean
          max_clients: number
          name: string
          phase: string | null
          player_ids: string[]
          private: boolean
          room_id: string
          room_name: string
          server_version: number
          updated_at: string
        }
        Insert: {
          clients?: number
          code?: string | null
          created_at?: string
          game_id: string
          locked?: boolean
          max_clients: number
          name?: string
          phase?: string | null
          player_ids?: string[]
          private?: boolean
          room_id: string
          room_name: string
          server_version?: number
          updated_at?: string
        }
        Update: {
          clients?: number
          code?: string | null
          created_at?: string
          game_id?: string
          locked?: boolean
          max_clients?: number
          name?: string
          phase?: string | null
          player_ids?: string[]
          private?: boolean
          room_id?: string
          room_name?: string
          server_version?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_rooms_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_saves: {
        Row: {
          data: Json
          game_id: string
          slot: string
          updated_at: string
          user_id: string
          version: number
        }
        Insert: {
          data: Json
          game_id: string
          slot: string
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          data?: Json
          game_id?: string
          slot?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_saves_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_saves_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_stats: {
        Row: {
          best_score: number | null
          game_id: string
          last_played_at: string | null
          losses: number
          playtime_s: number
          plays: number
          user_id: string
          wins: number
        }
        Insert: {
          best_score?: number | null
          game_id: string
          last_played_at?: string | null
          losses?: number
          playtime_s?: number
          plays?: number
          user_id: string
          wins?: number
        }
        Update: {
          best_score?: number | null
          game_id?: string
          last_played_at?: string | null
          losses?: number
          playtime_s?: number
          plays?: number
          user_id?: string
          wins?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_stats_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_stats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_versions: {
        Row: {
          entry_url: string
          game_id: string
          id: string
          manifest: Json
          published_at: string
          sha256: string
          size_bytes: number
          version: string
        }
        Insert: {
          entry_url: string
          game_id: string
          id?: string
          manifest: Json
          published_at?: string
          sha256: string
          size_bytes?: number
          version: string
        }
        Update: {
          entry_url?: string
          game_id?: string
          id?: string
          manifest?: Json
          published_at?: string
          sha256?: string
          size_bytes?: number
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_versions_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_visits_daily: {
        Row: {
          day: string
          game_id: string
          visits: number
        }
        Insert: {
          day: string
          game_id: string
          visits?: number
        }
        Update: {
          day?: string
          game_id?: string
          visits?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_visits_daily_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_votes: {
        Row: {
          created_at: string
          game_id: string
          liked: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          game_id: string
          liked: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          game_id?: string
          liked?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_votes_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          age_rating: Database["public"]["Enums"]["age_rating"]
          cover_url: string | null
          created_at: string
          current_version_id: string | null
          description: string
          engine: Database["public"]["Enums"]["game_engine"]
          feature_url: string | null
          featured_rank: number | null
          genres: string[]
          icon_url: string | null
          id: string
          max_players: number
          min_app_version: string
          min_players: number
          modes: Database["public"]["Enums"]["game_mode"][]
          orientation: Database["public"]["Enums"]["game_orientation"]
          screenshots: string[]
          status: Database["public"]["Enums"]["game_status"]
          title: string
          updated_at: string
          visits: number
        }
        Insert: {
          age_rating?: Database["public"]["Enums"]["age_rating"]
          cover_url?: string | null
          created_at?: string
          current_version_id?: string | null
          description?: string
          engine: Database["public"]["Enums"]["game_engine"]
          feature_url?: string | null
          featured_rank?: number | null
          genres?: string[]
          icon_url?: string | null
          id: string
          max_players?: number
          min_app_version?: string
          min_players?: number
          modes?: Database["public"]["Enums"]["game_mode"][]
          orientation?: Database["public"]["Enums"]["game_orientation"]
          screenshots?: string[]
          status?: Database["public"]["Enums"]["game_status"]
          title: string
          updated_at?: string
          visits?: number
        }
        Update: {
          age_rating?: Database["public"]["Enums"]["age_rating"]
          cover_url?: string | null
          created_at?: string
          current_version_id?: string | null
          description?: string
          engine?: Database["public"]["Enums"]["game_engine"]
          feature_url?: string | null
          featured_rank?: number | null
          genres?: string[]
          icon_url?: string | null
          id?: string
          max_players?: number
          min_app_version?: string
          min_players?: number
          modes?: Database["public"]["Enums"]["game_mode"][]
          orientation?: Database["public"]["Enums"]["game_orientation"]
          screenshots?: string[]
          status?: Database["public"]["Enums"]["game_status"]
          title?: string
          updated_at?: string
          visits?: number
        }
        Relationships: [
          {
            foreignKeyName: "games_current_version_fk"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "game_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          code: string | null
          created_at: string
          expires_at: string
          from_id: string
          game_id: string | null
          id: string
          kind: string
          party_id: string | null
          responded_at: string | null
          room_id: string | null
          status: string
          to_id: string
        }
        Insert: {
          code?: string | null
          created_at?: string
          expires_at?: string
          from_id: string
          game_id?: string | null
          id?: string
          kind: string
          party_id?: string | null
          responded_at?: string | null
          room_id?: string | null
          status?: string
          to_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          expires_at?: string
          from_id?: string
          game_id?: string | null
          id?: string
          kind?: string
          party_id?: string | null
          responded_at?: string | null
          room_id?: string | null
          status?: string
          to_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_from_id_fkey"
            columns: ["from_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_to_id_fkey"
            columns: ["to_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      leaderboard_entries: {
        Row: {
          leaderboard_id: string
          period_key: string
          score: number
          source: string
          updated_at: string
          user_id: string
        }
        Insert: {
          leaderboard_id: string
          period_key: string
          score: number
          source?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          leaderboard_id?: string
          period_key?: string
          score?: number
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leaderboard_entries_leaderboard_id_fkey"
            columns: ["leaderboard_id"]
            isOneToOne: false
            referencedRelation: "leaderboards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leaderboard_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      leaderboards: {
        Row: {
          created_at: string
          game_id: string
          id: string
          key: string
          max_score_per_minute: number | null
          mode: string
          period: string
          sort: string
        }
        Insert: {
          created_at?: string
          game_id: string
          id?: string
          key: string
          max_score_per_minute?: number | null
          mode?: string
          period?: string
          sort: string
        }
        Update: {
          created_at?: string
          game_id?: string
          id?: string
          key?: string
          max_score_per_minute?: number | null
          mode?: string
          period?: string
          sort?: string
        }
        Relationships: [
          {
            foreignKeyName: "leaderboards_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      match_results: {
        Row: {
          duration_s: number
          ended_at: string
          game_id: string
          match_id: string
          payload: Json
          private: boolean
          recorded_at: string
          room_id: string
          rounds: number
          started_at: string
          winner_id: string | null
        }
        Insert: {
          duration_s: number
          ended_at: string
          game_id: string
          match_id: string
          payload: Json
          private: boolean
          recorded_at?: string
          room_id: string
          rounds?: number
          started_at: string
          winner_id?: string | null
        }
        Update: {
          duration_s?: number
          ended_at?: string
          game_id?: string
          match_id?: string
          payload?: Json
          private?: boolean
          recorded_at?: string
          room_id?: string
          rounds?: number
          started_at?: string
          winner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "match_results_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          conversation_id: string
          created_at: string
          deleted_at: string | null
          id: string
          sender_id: string | null
        }
        Insert: {
          body: string
          conversation_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          sender_id?: string | null
        }
        Update: {
          body?: string
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      parties: {
        Row: {
          active_launch_id: string | null
          channel_key: string
          conversation_id: string
          created_at: string
          id: string
          leader_id: string
        }
        Insert: {
          active_launch_id?: string | null
          channel_key?: string
          conversation_id: string
          created_at?: string
          id?: string
          leader_id: string
        }
        Update: {
          active_launch_id?: string | null
          channel_key?: string
          conversation_id?: string
          created_at?: string
          id?: string
          leader_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parties_active_launch_id_fkey"
            columns: ["active_launch_id"]
            isOneToOne: false
            referencedRelation: "party_launches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parties_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parties_leader_id_fkey"
            columns: ["leader_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      party_launches: {
        Row: {
          code: string | null
          created_at: string
          expires_at: string
          game_id: string
          id: string
          leader_id: string
          party_id: string
          room_id: string
        }
        Insert: {
          code?: string | null
          created_at?: string
          expires_at: string
          game_id: string
          id?: string
          leader_id: string
          party_id: string
          room_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          expires_at?: string
          game_id?: string
          id?: string
          leader_id?: string
          party_id?: string
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "party_launches_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "party_launches_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
        ]
      }
      party_members: {
        Row: {
          joined_at: string
          party_id: string
          user_id: string
        }
        Insert: {
          joined_at?: string
          party_id: string
          user_id: string
        }
        Update: {
          joined_at?: string
          party_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "party_members_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "party_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      play_sessions: {
        Row: {
          ended_at: string | null
          game_id: string
          id: string
          playtime_s: number
          started_at: string
          user_id: string
          version: string | null
        }
        Insert: {
          ended_at?: string | null
          game_id: string
          id?: string
          playtime_s?: number
          started_at?: string
          user_id: string
          version?: string | null
        }
        Update: {
          ended_at?: string | null
          game_id?: string
          id?: string
          playtime_s?: number
          started_at?: string
          user_id?: string
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "play_sessions_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "play_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      player_progress: {
        Row: {
          level: number
          updated_at: string
          user_id: string
          xp: number
        }
        Insert: {
          level?: number
          updated_at?: string
          user_id: string
          xp?: number
        }
        Update: {
          level?: number
          updated_at?: string
          user_id?: string
          xp?: number
        }
        Relationships: [
          {
            foreignKeyName: "player_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      player_streaks: {
        Row: {
          bonus_paid_on: string | null
          current: number
          last_played_on: string | null
          longest: number
          updated_at: string
          user_id: string
        }
        Insert: {
          bonus_paid_on?: string | null
          current?: number
          last_played_on?: string | null
          longest?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          bonus_paid_on?: string | null
          current?: number
          last_played_on?: string | null
          longest?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_streaks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      presence: {
        Row: {
          game_id: string | null
          room_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          game_id?: string | null
          room_id?: string | null
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          game_id?: string | null
          room_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "presence_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "presence_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          bio: string | null
          birth_date: string
          created_at: string
          display_name: string | null
          id: string
          privacy: Json
          updated_at: string
          username: string
        }
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          birth_date: string
          created_at?: string
          display_name?: string | null
          id: string
          privacy?: Json
          updated_at?: string
          username: string
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string
          created_at?: string
          display_name?: string | null
          id?: string
          privacy?: Json
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      progress_rules: {
        Row: {
          description: string
          key: string
          updated_at: string
          value: number
        }
        Insert: {
          description?: string
          key: string
          updated_at?: string
          value: number
        }
        Update: {
          description?: string
          key?: string
          updated_at?: string
          value?: number
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          action: string
          refilled_at: string
          tokens: number
          user_id: string
        }
        Insert: {
          action: string
          refilled_at?: string
          tokens: number
          user_id: string
        }
        Update: {
          action?: string
          refilled_at?: string
          tokens?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_limits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          created_at: string
          game_id: string | null
          id: string
          last_reported_at: string
          message_snapshot: Json | null
          moderator_note: string | null
          note: string | null
          reason: string
          reporter_id: string | null
          reviewed_at: string | null
          room_id: string | null
          status: string
          target_id: string
          target_snapshot: Json
        }
        Insert: {
          created_at?: string
          game_id?: string | null
          id?: string
          last_reported_at?: string
          message_snapshot?: Json | null
          moderator_note?: string | null
          note?: string | null
          reason: string
          reporter_id?: string | null
          reviewed_at?: string | null
          room_id?: string | null
          status?: string
          target_id: string
          target_snapshot?: Json
        }
        Update: {
          created_at?: string
          game_id?: string | null
          id?: string
          last_reported_at?: string
          message_snapshot?: Json | null
          moderator_note?: string | null
          note?: string | null
          reason?: string
          reporter_id?: string | null
          reviewed_at?: string | null
          room_id?: string | null
          status?: string
          target_id?: string
          target_snapshot?: Json
        }
        Relationships: [
          {
            foreignKeyName: "reports_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_items: {
        Row: {
          available: boolean
          created_at: string
          data: Json
          description: string
          id: string
          kind: string
          name: string
          price: number
          sort: number
        }
        Insert: {
          available?: boolean
          created_at?: string
          data?: Json
          description?: string
          id: string
          kind: string
          name: string
          price: number
          sort?: number
        }
        Update: {
          available?: boolean
          created_at?: string
          data?: Json
          description?: string
          id?: string
          kind?: string
          name?: string
          price?: number
          sort?: number
        }
        Relationships: []
      }
      user_achievements: {
        Row: {
          achievement_id: string
          unlocked_at: string
          user_id: string
        }
        Insert: {
          achievement_id: string
          unlocked_at?: string
          user_id: string
        }
        Update: {
          achievement_id?: string
          unlocked_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_achievements_achievement_id_fkey"
            columns: ["achievement_id"]
            isOneToOne: false
            referencedRelation: "achievements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_achievements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_items: {
        Row: {
          acquired_at: string
          item_id: string
          price_paid: number
          user_id: string
        }
        Insert: {
          acquired_at?: string
          item_id: string
          price_paid?: number
          user_id: string
        }
        Update: {
          acquired_at?: string
          item_id?: string
          price_paid?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_sanctions: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          kind: string
          reason: string
          revoked_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          kind: string
          reason: string
          revoked_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          kind?: string
          reason?: string
          revoked_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_sanctions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wallets: {
        Row: {
          balance: number
          lifetime_earned: number
          updated_at: string
          user_id: string
        }
        Insert: {
          balance?: number
          lifetime_earned?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          lifetime_earned?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_ledger: {
        Row: {
          amount: number
          created_at: string
          game_id: string | null
          id: number
          level_after: number
          note: string | null
          reason: string
          ref: string
          user_id: string
          xp_after: number
        }
        Insert: {
          amount: number
          created_at?: string
          game_id?: string | null
          id?: number
          level_after: number
          note?: string | null
          reason: string
          ref: string
          user_id: string
          xp_after: number
        }
        Update: {
          amount?: number
          created_at?: string
          game_id?: string | null
          id?: number
          level_after?: number
          note?: string | null
          reason?: string
          ref?: string
          user_id?: string
          xp_after?: number
        }
        Relationships: [
          {
            foreignKeyName: "xp_ledger_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      abandon_play_session: { Args: { p_session_id: string }; Returns: undefined }
      block_user: { Args: { p_user_id: string }; Returns: undefined }
      buy_item: { Args: { p_item_id: string }; Returns: Json }
      cancel_invite: { Args: { p_invite_id: string }; Returns: undefined }
      claim_daily_challenge: { Args: { p_id: string }; Returns: Json }
      contains_banned_word: { Args: { input: string }; Returns: boolean }
      conversation_messages: {
        Args: { p_before?: string; p_conversation_id: string; p_limit?: number }
        Returns: {
          body: string
          created_at: string
          deleted: boolean
          id: string
          sender_id: string
        }[]
      }
      create_party: { Args: never; Returns: Json }
      delete_message: { Args: { p_message_id: string }; Returns: undefined }
      delete_my_account: { Args: never; Returns: undefined }
      end_play_session: {
        Args: { p_playtime_s?: number; p_session_id: string }
        Returns: undefined
      }
      equip_item: {
        Args: { p_item_id?: string; p_kind: string }
        Returns: Json
      }
      friend_join_target: { Args: { p_friend_id: string }; Returns: Json }
      friends_activity: {
        Args: { p_before?: string; p_before_id?: number; p_limit?: number }
        Returns: {
          actor_id: string
          avatar_url: string
          created_at: string
          display_name: string
          game_icon_url: string
          game_id: string
          game_title: string
          id: number
          kind: string
          payload: Json
          username: string
        }[]
      }
      friends_presence: {
        Args: never
        Returns: {
          game_id: string
          game_title: string
          joinable: boolean
          room_id: string
          status: string
          user_id: string
        }[]
      }
      friends_saves: {
        Args: { p_game_id: string; p_limit?: number; p_slot: string }
        Returns: {
          data: Json
          updated_at: string
          user_id: string
          username: string
        }[]
      }
      friendship_with: { Args: { p_user_id: string }; Returns: string }
      game_live_counts: {
        Args: never
        Returns: {
          game_id: string
          players: number
          rooms: number
        }[]
      }
      game_vote_summary: { Args: { p_game_id: string }; Returns: Json }
      heartbeat: {
        Args: { p_game_id?: string; p_room_id?: string; p_status: string }
        Returns: Json
      }
      invite_to_party: { Args: { p_user_id: string }; Returns: string }
      kick_from_party: { Args: { p_user_id: string }; Returns: undefined }
      leaderboard_top: {
        Args: {
          p_board_key: string
          p_game_id: string
          p_limit?: number
          p_scope?: string
        }
        Returns: {
          avatar_url: string
          is_me: boolean
          rank: number
          score: number
          user_id: string
          username: string
        }[]
      }
      leave_party: { Args: never; Returns: undefined }
      mark_conversation_read: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      my_conversations: {
        Args: { p_limit?: number }
        Returns: {
          conversation_id: string
          kind: string
          last_at: string
          last_body: string
          last_message_id: string
          last_sender_id: string
          muted: boolean
          other_avatar_url: string
          other_display_name: string
          other_user_id: string
          other_username: string
          party_id: string
          unread: number
        }[]
      }
      my_daily_challenges: {
        Args: never
        Returns: {
          claimed_at: string
          coins: number
          completed_at: string
          day: string
          expires_at: string
          game_id: string
          id: string
          kind: string
          progress: number
          resets_at: string
          slot: number
          target: number
          title: string
          xp: number
        }[]
      }
      my_friend_requests: {
        Args: never
        Returns: {
          avatar_url: string
          created_at: string
          direction: string
          display_name: string
          user_id: string
          username: string
        }[]
      }
      my_friends: {
        Args: { p_limit?: number }
        Returns: {
          avatar_url: string
          display_name: string
          since: string
          user_id: string
          username: string
        }[]
      }
      my_invites: {
        Args: never
        Returns: {
          created_at: string
          expires_at: string
          from_avatar_url: string
          from_display_name: string
          from_id: string
          from_username: string
          game_id: string
          game_title: string
          id: string
          kind: string
          party_id: string
          party_size: number
          room_id: string
        }[]
      }
      my_leaderboard_rank: {
        Args: { p_board_key: string; p_game_id: string }
        Returns: Json
      }
      my_party: { Args: never; Returns: Json }
      my_privacy: { Args: never; Returns: Json }
      my_progress: { Args: never; Returns: Json }
      my_streak: { Args: never; Returns: Json }
      my_wallet: { Args: never; Returns: Json }
      open_dm: { Args: { p_user_id: string }; Returns: string }
      owns_game: {
        Args: { p_game_id: string; p_user_id: string }
        Returns: boolean
      }
      period_key: { Args: { at?: string; period: string }; Returns: string }
      public_cosmetics: {
        Args: { p_user_ids: string[] }
        Returns: {
          data: Json
          item_id: string
          kind: string
          name: string
          user_id: string
        }[]
      }
      public_friends: {
        Args: { p_limit?: number; p_user_id: string }
        Returns: {
          avatar_url: string
          display_name: string
          since: string
          user_id: string
          username: string
        }[]
      }
      public_presence: { Args: { p_user_id: string }; Returns: Json }
      public_profile_games: {
        Args: { p_limit?: number; p_user_id: string }
        Returns: {
          best_score: number
          cover_url: string
          game_id: string
          icon_url: string
          last_played_at: string
          plays: number
          title: string
        }[]
      }
      public_profile_stats: { Args: { p_user_id: string }; Returns: Json }
      public_progress: { Args: { p_user_id: string }; Returns: Json }
      random_default_avatar: { Args: never; Returns: string }
      recently_played_with: {
        Args: { p_limit?: number }
        Returns: {
          avatar_url: string
          display_name: string
          friendship: string
          game_id: string
          game_title: string
          matches: number
          played_at: string
          user_id: string
          username: string
        }[]
      }
      record_play: {
        Args: { p_game_id: string; p_playtime_s?: number }
        Returns: undefined
      }
      release_username: { Args: never; Returns: undefined }
      remove_friend: { Args: { p_user_id: string }; Returns: undefined }
      report_user: {
        Args: {
          p_game_id?: string
          p_message_id?: string
          p_note?: string
          p_reason: string
          p_room_id?: string
          p_user_id: string
        }
        Returns: undefined
      }
      respond_friend_request: {
        Args: { p_accept: boolean; p_user_id: string }
        Returns: string
      }
      respond_invite: {
        Args: { p_accept: boolean; p_invite_id: string }
        Returns: Json
      }
      save_put: {
        Args: {
          p_data: Json
          p_game_id: string
          p_if_version?: number
          p_slot: string
        }
        Returns: number
      }
      search_profiles: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          avatar_url: string
          display_name: string
          friendship: string
          user_id: string
          username: string
        }[]
      }
      send_friend_request: { Args: { p_user_id: string }; Returns: string }
      send_message: {
        Args: { p_body: string; p_conversation_id: string }
        Returns: Json
      }
      send_room_invite: {
        Args: {
          p_code?: string
          p_game_id: string
          p_room_id: string
          p_user_id: string
        }
        Returns: string
      }
      server_party_launch_begin: {
        Args: { p_game_id: string; p_leader: string }
        Returns: Json
      }
      server_party_launch_commit: {
        Args: {
          p_code: string
          p_game_id: string
          p_leader: string
          p_party_id: string
          p_room_id: string
        }
        Returns: string
      }
      server_party_member: {
        Args: { p_launch_id: string; p_user: string }
        Returns: Json
      }
      server_record_match: { Args: { p_match: Json }; Returns: Json }
      server_record_visits: {
        Args: { p_count: number; p_game_id: string }
        Returns: undefined
      }
      server_remove_game_room: {
        Args: { p_room_id: string }
        Returns: undefined
      }
      server_sanction_status: { Args: { p_user_id: string }; Returns: Json }
      server_touch_game_rooms: {
        Args: { p_room_ids: string[] }
        Returns: number
      }
      server_upsert_game_room: {
        Args: { p_room: Json }
        Returns: undefined
      }
      set_conversation_muted: {
        Args: { p_conversation_id: string; p_muted: boolean }
        Returns: undefined
      }
      start_play_session: {
        Args: { p_game_id: string; p_version?: string }
        Returns: string
      }
      submit_solo_score: {
        Args: {
          p_board_key: string
          p_game_id: string
          p_score: number
          p_session_id: string
        }
        Returns: Json
      }
      take_rate_limit_token: {
        Args: {
          p_action: string
          p_capacity: number
          p_refill_per_s: number
          p_user_id: string
        }
        Returns: boolean
      }
      transfer_party_lead: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      trending_games: {
        Args: { p_days?: number; p_limit?: number }
        Returns: {
          age_rating: Database["public"]["Enums"]["age_rating"]
          cover_url: string
          created_at: string
          description: string
          feature_url: string
          featured_rank: number
          genres: string[]
          icon_url: string
          id: string
          max_players: number
          min_players: number
          recent_visits: number
          screenshots: string[]
          title: string
          visits: number
        }[]
      }
      unblock_user: { Args: { p_user_id: string }; Returns: undefined }
      unlock_achievement: {
        Args: { p_game_id: string; p_key: string }
        Returns: Json
      }
      unread_total: { Args: never; Returns: number }
      username_available: { Args: { p_username: string }; Returns: boolean }
      vote_game: { Args: { p_game_id: string; p_liked?: boolean }; Returns: Json }
    }
    Enums: {
      age_rating: "4+" | "9+" | "12+" | "17+"
      friendship_status: "pending" | "accepted"
      game_engine: "playcanvas" | "phaser" | "custom"
      game_mode: "solo" | "quick" | "browser" | "private" | "party"
      game_orientation: "portrait" | "landscape" | "any"
      game_status: "draft" | "published" | "hidden"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      age_rating: ["4+", "9+", "12+", "17+"],
      friendship_status: ["pending", "accepted"],
      game_engine: ["playcanvas", "phaser", "custom"],
      game_mode: ["solo", "quick", "browser", "private", "party"],
      game_orientation: ["portrait", "landscape", "any"],
      game_status: ["draft", "published", "hidden"],
    },
  },
} as const
