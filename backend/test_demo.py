"""Two-device API tests with isolated databases; rotation has its own real-media tests."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import tempfile
import unittest
import uuid

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from demo import create_demo_router


class DemoTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = Path(self.folder.name)
        self.app = FastAPI()
        self.app.include_router(create_demo_router(self.root, lambda path: None))
        self.a = TestClient(self.app)
        self.b = TestClient(self.app)
        self.user_a = self.a.post('/demo/profiles', json={'name': 'Alex', 'email': 'alex@example.com', 'birthday': '2000-01-01'}).json()
        self.user_b = self.b.post('/demo/profiles', json={'name': 'Bo', 'email': 'bo@example.com', 'birthday': '2001-02-02'}).json()
        self.a.headers['X-Demo-User'] = self.user_a['id']
        self.b.headers['X-Demo-User'] = self.user_b['id']
        self.now = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(minutes=1)

    def tearDown(self):
        self.a.close()
        self.b.close()
        self.folder.cleanup()

    def group(self, joined=True):
        result = self.a.post('/demo/groups', json={'name': '  '})
        self.assertEqual(result.status_code, 201, result.text)
        group = result.json()
        if joined:
            response = self.b.post('/demo/groups/join', json={'code': group['code'].lower()})
            self.assertEqual(response.status_code, 200, response.text)
        return group

    def upload(self, client, groups=(), when=None, vlog_id=None, **changes):
        when = when or self.now
        hour = when.replace(minute=0, second=0, microsecond=0)
        body = {'id': vlog_id or str(uuid.uuid4()), 'capturedAt': when.isoformat(), 'hourKey': hour.isoformat(), 'caption': 'Hello', 'groupIds': json.dumps(list(groups)), 'utcOffsetMinutes': '0', **changes}
        return client.post('/demo/vlogs', data=body, files={'file': ('clip.mp4', b'test-video', 'video/mp4')})

    def test_unique_profiles_and_explicit_email_resume_on_another_device(self):
        self.assertNotEqual(self.user_a['id'], self.user_b['id'])
        uuid.UUID(self.user_a['id'])
        duplicate = self.b.post('/demo/profiles', json={'name': 'Other', 'email': ' ALEX@EXAMPLE.COM '})
        self.assertEqual(duplicate.status_code, 409)
        resumed = self.b.post('/demo/profiles/login', json={'email': 'ALEX@EXAMPLE.COM'}).json()
        self.assertEqual(resumed['id'], self.user_a['id'])
        self.assertEqual(self.b.post('/demo/profiles/login', json={'email': 'missing@example.com'}).status_code, 404)

    def test_group_default_name_membership_and_idempotent_join(self):
        group = self.group()
        self.assertEqual(group['name'], 'Group')
        self.assertEqual(len(group['code']), 6)
        self.assertEqual(len(self.a.get('/demo/groups').json()), 1)
        again = self.b.post('/demo/groups/join', json={'code': group['code']}).json()
        self.assertEqual(len(again['members']), 2)
        self.assertTrue(all('email' not in member for member in again['members']))
        self.assertEqual(self.b.post('/demo/groups/join', json={'code': 'XXXXXX'}).status_code, 404)

    def test_all_members_can_rename_lock_unlock_and_locked_group_blocks_new_joins(self):
        group = self.group()
        response = self.b.patch(f'/demo/groups/{group["id"]}', json={'name': 'Our room', 'locked': True})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['locked'])
        self.assertEqual(self.a.get(f'/demo/groups/{group["id"]}').json()['name'], 'Our room')
        third = self.a.post('/demo/profiles', json={'name': 'C', 'email': 'c@example.com'}).json()
        headers = {'X-Demo-User': third['id']}
        self.assertEqual(self.a.post('/demo/groups/join', headers=headers, json={'code': group['code']}).status_code, 409)
        self.assertEqual(self.b.post('/demo/groups/join', json={'code': group['code']}).status_code, 200)
        self.a.patch(f'/demo/groups/{group["id"]}', json={'locked': False})
        self.assertEqual(self.a.post('/demo/groups/join', headers=headers, json={'code': group['code']}).status_code, 200)

    def test_nonmembers_cannot_view_mutate_or_upload_into_group(self):
        group = self.group(joined=False)
        path = f'/demo/groups/{group["id"]}'
        for result in [self.b.get(path), self.b.get(path + '/vlogs'), self.b.patch(path, json={'locked': True}), self.b.post(path + '/leave'), self.b.delete(path), self.upload(self.b, [group['id']])]:
            self.assertEqual(result.status_code, 404, result.text)
        self.assertEqual(self.b.get('/demo/vlogs').json(), [])
        self.assertEqual(list((self.root / 'media').glob('*.mp4')), [])

    def test_only_creator_can_delete_group_and_personal_vlog_survives(self):
        group = self.group()
        post = self.upload(self.a, [group['id']]).json()
        self.assertEqual(self.b.delete(f'/demo/groups/{group["id"]}').status_code, 403)
        self.assertEqual(self.a.delete(f'/demo/groups/{group["id"]}').status_code, 200)
        self.assertEqual(self.b.get('/demo/groups').json(), [])
        self.assertEqual(self.a.get('/demo/vlogs').json()[0]['id'], post['id'])
        self.assertEqual(self.b.get(post['uri'].replace(self.user_a['id'], self.user_b['id'])).status_code, 404)

    def test_leave_removes_shared_entries_access_and_last_member_deletes_empty_group(self):
        group = self.group()
        post = self.upload(self.b, [group['id']]).json()
        self.b.post(f'/demo/groups/{group["id"]}/leave')
        feed = self.a.get(f'/demo/groups/{group["id"]}/vlogs').json()
        self.assertEqual(len(feed['group']['members']), 1)
        self.assertEqual(feed['posts'], [])
        self.assertEqual(len(self.b.get('/demo/vlogs').json()), 1)
        self.assertEqual(self.b.get(f'/demo/groups/{group["id"]}/vlogs').status_code, 404)
        self.a.post(f'/demo/groups/{group["id"]}/leave')
        self.assertEqual(self.a.get('/demo/groups').json(), [])
        self.assertEqual(self.b.get(post['uri']).status_code, 200)

    def test_group_feed_and_playable_video_are_shared_between_two_clients(self):
        group = self.group()
        first = self.upload(self.a, [group['id']])
        second = self.upload(self.b, [group['id']])
        self.assertEqual(first.status_code, 201, first.text)
        self.assertEqual(second.status_code, 201, second.text)
        feed = self.b.get(f'/demo/groups/{group["id"]}/vlogs').json()
        self.assertEqual({p['userId'] for p in feed['posts']}, {self.user_a['id'], self.user_b['id']})
        self.assertEqual(len(self.a.get('/demo/vlogs').json()), 1)
        self.assertEqual(len(self.b.get('/demo/vlogs').json()), 1)
        response = self.b.get(feed['posts'][0]['uri'], headers={'Range': 'bytes=0-3'})
        self.assertEqual(response.status_code, 206)
        self.assertEqual(response.content, b'test')

    def test_one_vlog_per_hour_per_user_atomic_conflict_and_retry_idempotency(self):
        group = self.group()
        vlog_id = str(uuid.uuid4())
        first = self.upload(self.a, [group['id']], vlog_id=vlog_id)
        self.assertEqual(first.status_code, 201)
        retry = self.upload(self.a, [group['id']], vlog_id=vlog_id)
        self.assertEqual(retry.status_code, 201, retry.text)
        self.assertEqual(self.upload(self.a, [group['id']]).status_code, 409)
        self.assertEqual(self.upload(self.b, [group['id']]).status_code, 201)
        self.assertEqual(len(list((self.root / 'media').glob('*.mp4'))), 2)
        self.assertEqual(len(self.a.get(f'/demo/groups/{group["id"]}/vlogs').json()['posts']), 2)

    def test_concurrent_uploads_from_same_profile_cannot_both_claim_hour(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: self.upload(self.a).status_code, range(2)))
        self.assertEqual(sorted(results), [201, 409])
        self.assertEqual(len(self.a.get('/demo/vlogs').json()), 1)
        self.assertEqual(len(list((self.root / 'media').glob('*.mp4'))), 1)

    def test_multi_group_save_is_atomic_if_any_group_is_unavailable(self):
        group = self.group()
        result = self.upload(self.a, [group['id'], str(uuid.uuid4())])
        self.assertEqual(result.status_code, 404)
        self.assertEqual(self.a.get('/demo/vlogs').json(), [])
        self.assertEqual(self.a.get(f'/demo/groups/{group["id"]}/vlogs').json()['posts'], [])

    def test_caption_and_delete_update_all_group_views_and_free_hour(self):
        group = self.group()
        post = self.upload(self.a, [group['id']]).json()
        path = f'/demo/vlogs/{post["id"]}'
        self.assertEqual(self.b.patch(path, json={'caption': 'Not mine'}).status_code, 404)
        self.assertEqual(self.b.delete(path).status_code, 404)
        self.a.patch(path, json={'caption': 'Changed'})
        self.assertEqual(self.b.get(f'/demo/groups/{group["id"]}/vlogs').json()['posts'][0]['caption'], 'Changed')
        self.a.delete(path)
        self.assertEqual(self.b.get(f'/demo/groups/{group["id"]}/vlogs').json()['posts'], [])
        self.assertEqual(list((self.root / 'media').glob('*.mp4')), [])
        self.assertEqual(self.upload(self.a).status_code, 201)

    def test_server_restart_keeps_profiles_groups_and_media(self):
        group = self.group()
        self.upload(self.a, [group['id']])
        fresh = FastAPI()
        fresh.include_router(create_demo_router(self.root, lambda path: None))
        with TestClient(fresh) as client:
            client.headers['X-Demo-User'] = self.user_b['id']
            self.assertEqual(len(client.get('/demo/groups').json()), 1)
            feed = client.get(f'/demo/groups/{group["id"]}/vlogs').json()
            self.assertEqual(len(feed['posts']), 1)
            self.assertEqual(client.get(feed['posts'][0]['uri']).status_code, 200)

    def test_invalid_timestamps_wrong_hour_and_video_validation_keep_database_empty(self):
        for changes in [{'capturedAt': 'invalid'}, {'hourKey': self.now.isoformat()}, {'groupIds': '{}'}, {'id': '../bad'}, {'utcOffsetMinutes': '9999'}]:
            self.assertEqual(self.upload(self.a, **changes).status_code, 422)
        def reject(path):
            raise HTTPException(422, 'Invalid video')
        fresh = FastAPI()
        fresh.include_router(create_demo_router(self.root, reject))
        with TestClient(fresh) as client:
            client.headers['X-Demo-User'] = self.user_a['id']
            self.assertEqual(self.upload(client).status_code, 422)
        self.assertEqual(self.a.get('/demo/vlogs').json(), [])
        self.assertEqual(list((self.root / 'media').glob('*.mp4')), [])

    def test_profile_updates_and_avatar_are_visible_to_group_members(self):
        group = self.group()
        image = b'\xff\xd8\xffdemo-photo'
        photo = self.a.put('/demo/profiles/me/photo', files={'file': ('photo.jpg', image, 'image/jpeg')})
        self.assertEqual(photo.status_code, 200)
        self.a.patch('/demo/profiles/me', json={'name': 'Alex new', 'email': 'alex@example.com', 'birthday': '2000-01-01'})
        members = self.b.get(f'/demo/groups/{group["id"]}').json()['members']
        alex = next(m for m in members if m['id'] == self.user_a['id'])
        self.assertEqual(alex['name'], 'Alex new')
        self.assertEqual(self.b.get(alex['photoUri']).content, image)
        self.a.delete('/demo/profiles/me/photo')
        self.assertIsNone(self.b.get(f'/demo/groups/{group["id"]}').json()['members'][0]['photoUri'])

    def test_recording_hours_support_half_hour_zones_and_repeated_daylight_saving_hours(self):
        for vlog_id, captured, offset, hour in [
            ('india', '2025-01-01T12:40:00+00:00', -330, '2025-01-01T12:30:00+00:00'),
            ('first-fold', '2025-11-02T08:10:00+00:00', 420, '2025-11-02T08:00:00+00:00'),
            ('second-fold', '2025-11-02T09:10:00+00:00', 480, '2025-11-02T09:00:00+00:00'),
        ]:
            result = self.upload(self.a, vlog_id=vlog_id, when=datetime.fromisoformat(captured), hourKey=hour, utcOffsetMinutes=str(offset))
            self.assertEqual(result.status_code, 201, result.text)
        self.assertEqual(len(self.a.get('/demo/vlogs').json()), 3)


if __name__ == '__main__':
    unittest.main()
