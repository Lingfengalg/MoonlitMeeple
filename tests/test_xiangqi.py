# SPDX-License-Identifier: GPL-3.0-or-later
"""Xiangqi move geometry, replay, edge cases and complete games. No network."""
from collections import Counter
import unittest
from server.xiangqi import (
    Xiangqi, SQUARES, QUIET_LIMIT, attacked, initial, legal_moves, moved,
    notation, owner, targets,
)

index = SQUARES.index
MATE = 'h2e2 a6a5 e2e6 i6i5 b2b5 g6g5 b5e5'.split()


def game(seed=0):
    return Xiangqi([{'id':1},{'id':2}],1,{},seed)


def puzzle(turn=1, **position):
    g=game()
    g.board=['']*90
    for key,piece in position.items():
        g.board[index(key)]=piece
    g.turn=turn
    g._begin()
    return g


def play(g,move,**kwargs):
    g.act(g.turn,dict(op='move',ucci=move,**kwargs))


def destinations(g,src):
    return {key[2:] for key in g.choices if key[:2]==src}


def inventory(g):
    return Counter(filter(None,g.board+g.captured[0]+g.captured[1]))


class XiangqiRules(unittest.TestCase):
    def refuse(self,g,pid,action):
        before=[g.view(i) for i in (1,2)]
        with self.assertRaises(ValueError):
            g.act(pid,action)
        self.assertEqual(before,[g.view(i) for i in (1,2)])

    def test_orientation_and_three_level_perft(self):
        self.assertEqual(''.join(initial()[:9]),'rnbakabnr')
        self.assertEqual(''.join(initial()[-9:]),'RNBAKABNR')
        def nodes(board,pid,depth):
            if depth==1:
                return sum(1 for _ in legal_moves(board,pid))
            return sum(nodes(moved(board,*m),3-pid,depth-1) for m in legal_moves(board,pid))
        self.assertEqual([nodes(initial(),1,d) for d in (1,2,3)],[44,1920,79666])

    def test_facing_kings_and_moving_a_screen(self):
        g=puzzle(e0='K',e9='k',e4='R')
        self.assertIn('e4e8',g.choices)
        self.assertNotIn('e4d4',g.choices)
        self.refuse(g,1,dict(op='move',ucci='e4e9'))
        g=puzzle(d0='K',e9='k',a6='P')
        self.assertNotIn('d0e0',g.choices)
        self.assertNotIn('d0c0',g.choices)
        self.assertEqual(destinations(g,'d0'),{'d1'})

    def test_bishop_eye_river_and_guard_palace(self):
        g=puzzle(d0='K',e9='k',c4='B',b3='P',e1='A')
        self.assertEqual(destinations(g,'c4'),{'e2'})
        self.assertEqual(destinations(g,'e1'),{'f0','d2','f2'})
        g=puzzle(2,e0='K',d9='k',g5='b',h6='p',e8='a')
        self.assertEqual(destinations(g,'g5'),{'e7'})
        self.assertEqual(destinations(g,'e8'),{'f9','d7','f7'})

    def test_horse_leg_and_blocking_horse_check(self):
        g=puzzle(d0='K',e9='k',e5='N',e6='P',f5='p')
        self.assertEqual(destinations(g,'e5'),{'c6','c4','d3','f3'})
        g=puzzle(e0='K',d9='k',d2='n',a1='R')
        self.assertEqual(g.check,'e0')
        self.assertIn('a1d1',g.choices)
        play(g,'a1d1')
        self.assertFalse(attacked(g.board,index('e0'),2))

    def test_cannon_screen_and_rook_ray(self):
        g=puzzle(e0='K',d9='k',a0='C',a3='P',a6='p',a9='r')
        self.assertEqual(destinations(g,'a0') & {'a1','a2','a3','a4','a5','a6','a7','a8','a9'},
                         {'a1','a2','a6'})
        self.assertNotIn('a0a9',g.choices)
        g=puzzle(e0='K',d9='k',a0='R',a3='p',a7='r')
        self.assertIn('a0a3',g.choices)
        self.assertNotIn('a0a4',g.choices)
        g=puzzle(e0='K',d9='k',e7='c',e3='R')
        self.assertEqual(g.check,'e0')
        self.assertIn('e3f3',g.choices)
        play(g,'e3f3')
        self.assertFalse(attacked(g.board,index('e0'),2))

    def test_soldier_crossing_edges_and_direction(self):
        g=puzzle(e0='K',d9='k',a4='P',f5='P',i9='P')
        self.assertEqual(destinations(g,'a4'),{'a5'})
        self.assertEqual(destinations(g,'f5'),{'e5','g5','f6'})
        self.assertEqual(destinations(g,'i9'),{'h9'})
        g=puzzle(2,d0='K',e9='k',a5='p',f4='p',i0='p')
        self.assertEqual(destinations(g,'a5'),{'a4'})
        self.assertEqual(destinations(g,'f4'),{'e4','g4','f3'})
        self.assertEqual(destinations(g,'i0'),{'h0'})

    def test_reverse_threats_against_independent_forward_lookup(self):
        g=game(7)
        for _ in range(15):
            for pid in (1,2):
                all_targets={to for i,v in enumerate(g.board) if owner(v)==pid for to in targets(g.board,i)}
                for sq,value in enumerate(g.board):
                    if value and owner(value)!=pid:
                        self.assertEqual(attacked(g.board,sq,pid),sq in all_targets,(pid,sq))
            g.act(g.turn,g.bot_action())

    def test_mate_replay_capture_and_notation(self):
        g=game()
        inventory0=inventory(g)
        for n,key in enumerate(MATE,1):
            self.assertIn(key,g.view(g.turn)['legal'])
            self.assertFalse(g.view(3-g.turn)['legal'])
            play(g,key)
            self.assertEqual(inventory(g),inventory0)
            self.assertEqual(g.ply,n)
        self.assertEqual(g.history[0],'1 炮二平五 h2e2')
        self.assertEqual(g.history[1],'2 卒1进1 a6a5')
        self.assertEqual(g.captured,[['p'],[]])
        self.assertEqual((g.winner,g.reason,g.check,g.quiet),(1,'mate','e9',4))
        self.assertEqual(g.view(1),g.view(2))
        self.refuse(g,2,{'op':'resign'})
        with self.assertRaises(ValueError):
            g.bot_action()

    def test_same_file_disambiguation(self):
        g=puzzle(e0='K',d9='k',e2='C',e6='C',g2='n',g5='n')
        self.assertEqual(notation(g.board,index('e6'),index('f6')),'前炮平四')
        self.assertEqual(notation(g.board,index('g5'),index('f3')),'后马进6')

    def test_stalemate_is_a_loss(self):
        g=puzzle(e0='K',e9='k',e4='P',a7='R',d7='R',f7='R')
        play(g,'a7a8')
        self.assertEqual((g.reason,g.winner,g.check),('blocked',1,''))
        self.assertFalse(g.choices)

    def test_third_repetition_includes_player_to_move(self):
        g=game()
        for n in (2,3):
            for key in ('b0c2','b9c7','c2b0','c7b9'):
                play(g,key)
            self.assertEqual(g.view(1)['repetitions'],n)
            self.assertEqual(g.over,n==3)
        self.assertEqual((g.winner,g.reason),(0,'repetition'))

    def test_one_sided_perpetual_both_colors_and_offsets(self):
        for turn,pieces,cycle,winner in [
            (1,dict(e0='K',e9='k',e4='P',d7='R'),'d7e7 e9d9 e7d7 d9e9',2),
            (2,dict(e0='K',e9='k',e4='P',e7='R'),'e9d9 e7d7 d9e9 d7e7',2),
            (2,dict(e0='K',e9='k',e5='p',d2='r'),'d2e2 e0d0 e2d2 d0e0',1)]:
            g=puzzle(turn,**pieces)
            for move in cycle.split()*2:
                play(g,move)
            self.assertEqual((g.reason,g.winner),('perpetual',winner))

    def test_no_capture_limit_reset_and_defensive_material(self):
        g=game()
        g.quiet=QUIET_LIMIT-1
        play(g,'a3a4')
        self.assertEqual((g.reason,g.winner),('limit',0))
        g=game()
        g.quiet=QUIET_LIMIT-1
        play(g,'h2h9')
        self.assertEqual(g.quiet,0)
        self.assertFalse(g.over)
        self.assertEqual(len(g.seen),1)
        g=puzzle(e0='K',d9='k',d0='A',e1='p')
        play(g,'d0e1')
        self.assertEqual((g.reason,g.winner),('material',0))

    def test_draw_offer_only_as_part_of_move(self):
        g=game()
        self.refuse(g,1,{'op':'accept'})
        self.refuse(g,1,{'op':'move','ucci':'h2e2','offer':1})
        play(g,'h2e2',offer=True)
        self.refuse(g,1,{'op':'accept'})
        self.assertEqual(g.offered,1)
        play(g,'a6a5')
        self.assertEqual(g.offered,0)
        self.refuse(g,1,{'op':'accept'})
        play(g,'e2e6',offer=True)
        g.act(2,{'op':'accept'})
        self.assertEqual((g.winner,g.reason,g.ply),(0,'agreed',3))

    def test_detached_state_wrong_action_or_seat(self):
        g=game()
        data=g.view(1)
        data['board'].clear()
        data['captured'][0].append('a')
        data['legal'].clear()
        self.assertEqual(g.board,initial())
        self.assertEqual(g.captured,[[],[]])
        self.assertEqual(len(g.choices),44)
        for pid in (0,True,2,'1',None):
            self.refuse(g,pid,{'op':'move','ucci':'h2e2'})
        for bad in (None,False,[],{'op':'move','ucci':[]},{'op':'resign','seat':1},
                    {'op':'move','ucci':'h2e2','winner':2},{'op':'move','ucci':'h2e2+'},
                    {'op':'move','ucci':'a0a4'},{'op':'move','ucci':'a9a8'}):
            self.refuse(g,1,bad)
        g.act(2,{'op':'resign'})
        self.assertEqual((g.winner,g.reason),(1,'resign'))

    def test_bot_matches_finish_and_keep_all_32_pieces(self):
        results=set()
        for seed in range(16):
            g=game(seed)
            original=inventory(g)
            while not g.over:
                self.assertLess(g.ply,600)
                cmd=g.bot_action()
                self.assertIn(cmd['ucci'],g.choices)
                g.act(g.turn,cmd)
                self.assertEqual(inventory(g),original)
            self.assertLessEqual(len(g.history),40)
            results.add(g.reason)
        self.assertIn('mate',results)
        self.assertTrue(results<={'mate','blocked','perpetual','material','repetition','limit'})


if __name__=='__main__':
    unittest.main()
